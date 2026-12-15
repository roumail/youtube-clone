// The browser reader: docs/web.md is its contract. It loads its own Shaka
// Player and format.json from the folder it is served from.

const here = (file) => new URL(file, import.meta.url).href;

// Both at once: the app can't start before they are here.
const [format] = await Promise.all([
  fetch(here('format.json')).then((r) => r.json()),
  new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = here('shaka-player-5.3.8.compiled.js');
    script.onload = resolve;
    script.onerror = () => reject(new Error('the video player could not be loaded'));
    document.head.append(script);
  }),
]);
shaka.polyfill.installAll();

const EXT = format.extensions[0];
const extensionOf = (name) => format.extensions.find((e) => name.toLowerCase().endsWith(e));

export const isContainer = (name) => Boolean(extensionOf(name));

export function titleOf(name) {
  const ext = extensionOf(name);
  return ext ? name.slice(0, -ext.length) : name;
}

export function requireContainer(name) {
  if (!isContainer(name)) throw new Error(`${name} isn't a ${EXT} file`);
}

export function fileSource(file) {
  requireContainer(file.name);
  return { name: file.name, size: file.size, read: (start, end) => file.slice(start, end).arrayBuffer() };
}

// ---------- the archive ----------

// The start of a file holds its header, manifest, poster and the first parts'
// headers: it is read in one go, and reads inside it are answered from that
// one read (each source over the network is a request per read). Kept in
// memory with the source, never stored.
const START = 65536;
const starts = new WeakMap();
function headed(source) {
  if (!starts.has(source)) {
    let start = null;
    const startRead = () => {
      start ??= source.read(0, START).then((b) => new Uint8Array(b));
      start.catch(() => { start = null; });
      return start;
    };
    starts.set(source, {
      ...source,
      read: async (from, to) => {
        if (to > START) return source.read(from, to);
        const bytes = await startRead();
        return to <= bytes.length ? bytes.slice(from, to).buffer : source.read(from, to);
      },
    });
  }
  return starts.get(source);
}

// The tar header at `offset`, or null at the end of the archive (or if it isn't one).
async function header(source, offset) {
  const h = new Uint8Array(await source.read(offset, offset + 512));
  if (String.fromCharCode(...h.subarray(257, 262)) !== 'ustar') return null;
  // bsdtar ends the size with a space, GNU tar with a NUL: parseInt stops at either.
  const size = parseInt(String.fromCharCode(...h.subarray(124, 136)), 8);
  const data = offset + 512;
  return { name: new TextDecoder().decode(h.subarray(0, h.indexOf(0))), size, data, next: data + Math.ceil(size / 512) * 512 };
}

// A source's header is read once: reading it again (readHeader, then load or
// store) gives the first result. Kept in memory with the source, never stored.
const metas = new WeakMap();
function readMeta(source) {
  if (!metas.has(source)) {
    const reading = readMetaNow(source);
    metas.set(source, reading);
    reading.catch(() => metas.delete(source));
  }
  return metas.get(source);
}

async function readMetaNow(original) {
  const source = headed(original);
  const h = await header(source, 0);
  if (!h) throw new Error(`${source.name} isn't a readable ${EXT} file`);
  const meta = format.headers.includes(h.name)
    ? JSON.parse(new TextDecoder().decode(await source.read(h.data, h.data + h.size)))
    : {};
  if (meta.format !== format.format) throw new Error(`${source.name} was made by an older version of the tools: prepare it again`);
  return { title: meta.title, original: meta.source, next: h.next };
}

// The parts after the header, each { name, size, read(start, end) }, checked to
// form one prepared video.
async function readParts(original) {
  const { next } = await readMeta(original);
  const source = headed(original);
  const parts = [];
  for (let h = await header(source, next); h; h = await header(source, h.next)) {
    const { data } = h;
    parts.push({ name: h.name, size: h.size, read: (start, end) => source.read(data + start, data + end) });
  }
  const manifests = parts.filter((p) => p.name.toLowerCase().endsWith('.mpd'));
  if (manifests.length !== 1) throw new Error(`expected exactly one .mpd file, got ${manifests.length}`);
  const names = new Set(parts.map((p) => p.name));
  const missing = ['video.mp4', 'audio.mp4', 'poster.jpg'].filter((n) => !names.has(n));
  if (missing.length) throw new Error(`missing: ${missing.join(', ')}`);
  return { parts, manifest: manifests[0], poster: parts.find((p) => p.name === 'poster.jpg') };
}

export async function readHeader(source) {
  const { title, original } = await readMeta(source);
  return { title, original };
}

export async function readPoster(source) {
  const { poster } = await readParts(source);
  const blob = new Blob([await poster.read(0, poster.size)], { type: 'image/jpeg' });
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

// ---------- Shaka reads the parts through a "local:" scheme ----------
// Each registration has its own host: every video's parts have the same names,
// and several can be read at once. Relative segment URLs in the manifest
// ("video.mp4") resolve against it; byte ranges read just those bytes.

const registered = new Map(); // host -> Map(part name -> part)
let lastHost = 0;
const newHost = () => `v${++lastHost}`;

function register({ parts, manifest }, host) {
  registered.set(host, new Map(parts.map((p) => [p.name, p])));
  return `local://${host}/${encodeURIComponent(manifest.name)}`;
}

shaka.net.NetworkingEngine.registerScheme('local', (uri, request) => {
  const [, host, name] = /^local:\/\/([^/]+)\/(.*)$/.exec(uri);
  const part = registered.get(host).get(decodeURIComponent(name));
  const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers?.Range ?? request.headers?.range ?? '');
  const op = (range ? part.read(Number(range[1]), Number(range[2]) + 1) : part.read(0, part.size)).then((data) => ({
    uri, originalUri: uri, data, headers: {}, status: range ? 206 : 200, fromCache: false,
  }));
  return shaka.util.AbortableOperation.notAbortable(op);
}, shaka.net.NetworkingEngine.PluginPriority.APPLICATION);

// ---------- stored on this device ----------

async function withStorage(fn) {
  const storage = new shaka.offline.Storage();
  try {
    return await fn(storage);
  } finally {
    await storage.destroy();
  }
}

const entry = ({ offlineUri, size, appMetadata }) => ({ offlineUri, size, appMetadata });

export async function store(source, appMetadata, onProgress) {
  const { title } = await readMeta(source);
  const host = newHost();
  const uri = register(await readParts(source), host);
  try {
    return await withStorage(async (storage) => {
      storage.configure({
        offline: {
          // Never Shaka's default track picker: on P3 screens it drops SDR video
          // and stores 0 tracks without an error. prepare makes exactly one variant.
          trackSelectionCallback: async (tracks) => tracks.filter((t) => t.type === 'variant').slice(0, 1),
          downloadSizeCallback: async () => true,
          progressCallback: (_content, progress) => onProgress?.(progress),
        },
      });
      const stored = await storage.store(uri, appMetadata).promise;
      if (!stored.tracks.some((t) => t.type === 'variant') || !stored.size) {
        await storage.remove(stored.offlineUri);
        throw new Error(`"${appMetadata?.title ?? title}" can't be played on this device (no playable tracks).`);
      }
      onProgress?.(1);
      return entry(stored);
    });
  } finally {
    registered.delete(host);
  }
}

export async function listStored() {
  const all = await withStorage((s) => s.list());
  return all.filter((c) => c.size > 0 && !c.isIncomplete).map(entry);
}

export async function removeStored(offlineUri) {
  await withStorage((s) => s.remove(offlineUri));
}

// ---------- playing ----------

// A player on a <video>. load() leaves it paused at 0:00; playing is the app's
// video.play(). prepare() gets one video ready ahead of time (Shaka's preload:
// the manifest and the first segments, in memory) without touching the <video>.
export function attach(video) {
  let player = null;
  let attached = false;
  let host = null; // the loaded video's parts, if it is read from a source
  let prepared = null; // the one video prepared, not loaded yet
  const handles = new WeakMap(); // handle -> what was prepared
  const shakaPlayer = () => (player ??= new shaka.Player());
  const free = (h) => { if (h) registered.delete(h); };

  // What Shaka loads for an offlineUri or a source; a source's parts are
  // registered under host h.
  const uriOf = async (what, h) => (typeof what === 'string' ? what : register(await readParts(what), h));

  function release(p) {
    if (!p || p.released || p.used) return Promise.resolve();
    p.released = true;
    if (prepared === p) prepared = null;
    return p.ready.then(() => p.manager?.destroy()).catch(() => {}).finally(() => free(p.host));
  }

  return {
    prepare(what) {
      release(prepared);
      const p = {
        name: typeof what === 'string' ? what : what.name, host: newHost(), uri: null, manager: null, error: null, released: false, used: false,
      };
      p.ready = (async () => {
        try {
          p.uri = await uriOf(what, p.host);
          // A stored video is on the device already: nothing to get ready.
          if (typeof what !== 'string' && !p.released) {
            p.manager = await shakaPlayer().preload(p.uri, 0);
            await p.manager?.waitForFinish();
          }
        } catch (e) {
          p.error = e;
        }
      })();
      const handle = { ready: p.ready, release: () => release(p) };
      handles.set(handle, p);
      prepared = p;
      return handle;
    },
    async load(what) {
      const p = handles.get(what);
      let next = null;
      let target;
      if (p) {
        if (p.released) throw new Error(`${p.name} was released: prepare it again`);
        p.used = true;
        if (prepared === p) prepared = null;
        await p.ready;
        next = p.host;
        if (p.error) {
          free(next);
          throw p.error;
        }
        target = p.manager ?? p.uri;
      } else {
        next = newHost();
        try {
          target = await uriOf(what, next);
        } catch (e) {
          free(next);
          throw e;
        }
      }
      try {
        if (!attached) {
          await shakaPlayer().attach(video);
          attached = true;
        }
        await player.load(target, 0);
      } finally {
        free(host);
        host = next;
      }
      video.pause();
      video.currentTime = 0;
    },
    async unload() {
      video.pause();
      await release(prepared);
      if (player) await player.unload();
      free(host);
      host = null;
    },
  };
}
