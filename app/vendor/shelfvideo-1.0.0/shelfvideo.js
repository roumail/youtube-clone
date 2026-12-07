// The browser reader: docs/web.md is its contract. It loads its own Shaka
// Player and format.json from the folder it is served from.

const here = (file) => new URL(file, import.meta.url).href;

const format = await (await fetch(here('format.json'))).json();
await new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = here('shaka-player-5.3.5.compiled.js');
  script.onload = resolve;
  script.onerror = () => reject(new Error('the video player could not be loaded'));
  document.head.append(script);
});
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

// The tar header at `offset`, or null at the end of the archive (or if it isn't one).
async function header(source, offset) {
  const h = new Uint8Array(await source.read(offset, offset + 512));
  if (String.fromCharCode(...h.subarray(257, 262)) !== 'ustar') return null;
  // bsdtar ends the size with a space, GNU tar with a NUL: parseInt stops at either.
  const size = parseInt(String.fromCharCode(...h.subarray(124, 136)), 8);
  const data = offset + 512;
  return { name: new TextDecoder().decode(h.subarray(0, h.indexOf(0))), size, data, next: data + Math.ceil(size / 512) * 512 };
}

async function readMeta(source) {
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
async function readParts(source) {
  const { next } = await readMeta(source);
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

export function attach(video) {
  const host = newHost(); // this player's streamed video, if any
  let player = null;
  return {
    async load(what) {
      if (!player) {
        player = new shaka.Player();
        await player.attach(video);
      }
      const uri = typeof what === 'string' ? what : register(await readParts(what), host);
      await player.load(uri, 0);
      video.pause();
      video.currentTime = 0;
    },
    async unload() {
      video.pause();
      if (player) await player.unload();
      registered.delete(host);
    },
  };
}
