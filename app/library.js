// This device's catalogue: stored videos (a copy in Shaka offline storage, added
// with "Add video") and streamed videos (title and poster only; they play from
// Google Drive, streamed.js).
import {
  readHead, readParts, describeParts, registerParts, releaseParts, posterDataUrl, CONTAINER_EXT,
} from './local-scheme.js';
import { listStreamed, saveStreamed } from './streamed.js';
import { grouped, byLibraryOrder } from './series.js';

// Never use Shaka's default track picker: on P3 screens it drops SDR video and
// stores 0 tracks without an error. kidsvideo prepare produces exactly one variant.
const pickSingleVariant = async (tracks) => tracks.filter((t) => t.type === 'variant').slice(0, 1);

async function withStorage(fn) {
  const storage = new shaka.offline.Storage();
  try {
    return await fn(storage);
  } finally {
    await storage.destroy();
  }
}

const isUsable = (c) => c.size > 0 && !c.isIncomplete;

const sizeText = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

// Space is checked against the video's real size (its .kidsvideo). Shaka's own
// check guesses the size from the manifest's peak bitrate, which for films is
// several times too big, and refuses videos that would fit.
async function checkSpace(title, needed) {
  const estimate = await navigator.storage.estimate();
  const free = Math.max(0, estimate.quota - estimate.usage);
  if (needed > free) {
    throw new Error(`not enough space on this device ("${title}" needs ${sizeText(needed)}, ${sizeText(free)} is free)`);
  }
}

/**
 * The catalogue, in library order: stored videos that can actually be played
 * (Shaka StoredContent) and streamed ones; playsFrom says which ('device' / 'drive').
 * A streamed video's download (a stored copy, appMetadata.downloadOf) is not
 * listed on its own: it is the streamed entry's `download` (its offline URI).
 */
export async function listVideos() {
  const usable = (await withStorage((s) => s.list())).filter(isUsable);
  const downloads = new Map(usable.filter((c) => c.appMetadata.downloadOf).map((c) => [c.appMetadata.downloadOf, c.offlineUri]));
  const stored = usable.filter((c) => !c.appMetadata.downloadOf).map((c) => ({ ...c, playsFrom: 'device' }));
  const streamed = (await listStreamed()).map((c) => ({ ...c, playsFrom: 'drive', download: downloads.get(c.offlineUri) }));
  return grouped([...stored, ...streamed]).sort(byLibraryOrder);
}

// No duplicates (owner decision 2026-11-19), refused before anything is
// stored: a video made from the same original (kidsvideo.json's source), even
// under another name; for videos that don't say, the same title.
async function refuseDuplicate(title, source) {
  const same = (c) => (c.appMetadata.source && source
    ? c.appMetadata.source === source
    : c.appMetadata.title.toLocaleLowerCase() === title.toLocaleLowerCase());
  const there = (await listVideos()).find(same);
  if (there) {
    const as = there.appMetadata.title === title ? '' : `, as "${there.appMetadata.title}"`;
    throw Object.assign(new Error(`"${title}" is already in the library${as}`), { duplicate: true });
  }
}

/**
 * Add a video from Google Drive as streamed: reads kidsvideo.json, the part
 * headers and the poster, never the audio or video. Needs no free space. Its
 * title is its file name (shelf.js keeps it up to date, and finds its folder).
 */
export async function addStreamed(source) {
  const { source: original, next } = await readHead(source);
  const title = source.name.slice(0, -CONTAINER_EXT.length);
  await refuseDuplicate(title, original);
  const { poster } = describeParts(await readParts(source, next));
  const entry = {
    offlineUri: `drive:${source.id}`,
    file: { id: source.id, name: source.name, size: source.size },
    appMetadata: { title, poster: await posterDataUrl(poster), source: original },
  };
  await saveStreamed(entry);
  return entry;
}

/** A streamed video's local: URI for the player, read from Google Drive now. */
export async function streamUri(source) {
  const { next } = await readHead(source);
  return registerParts(await readParts(source, next), 'player');
}

/**
 * Store one prepared video from a .kidsvideo byte source: a picked file, or a
 * streamed video's file in Google Drive when downloading it (downloadOf: the
 * streamed entry's URI). Reports progress 0..1.
 * Throws on any failure and leaves nothing behind: an entry that kept 0 tracks
 * is removed. Format, duplicates and space are checked from kidsvideo.json and
 * the file's size, before the parts are read.
 */
export async function importVideo(source, onProgress, downloadOf) {
  const { title, source: original, next } = await readHead(source);
  if (!downloadOf) await refuseDuplicate(title, original); // a download belongs to its streamed entry
  await checkSpace(title, source.size);
  const parts = await readParts(source, next);
  const { poster } = describeParts(parts);
  const posterUrl = await posterDataUrl(poster);
  const uri = registerParts(parts);
  try {
    return await storeParts(uri, { title, poster: posterUrl, downloadOf, source: original }, onProgress);
  } finally {
    releaseParts(uri);
  }
}

function storeParts(uri, appMetadata, onProgress) {
  const { title } = appMetadata;
  return withStorage(async (storage) => {
    storage.configure({
      offline: {
        trackSelectionCallback: pickSingleVariant,
        downloadSizeCallback: async () => true, // checked by checkSpace, with the real size
        progressCallback: (_content, progress) => onProgress?.(progress),
      },
    });
    const stored = await storage.store(uri, appMetadata).promise;
    const kept = stored.tracks.filter((t) => t.type === 'variant').length;
    if (!kept || !stored.size) {
      await storage.remove(stored.offlineUri);
      throw new Error(`"${title}" can't be played on this device (no playable tracks).`);
    }
    return stored;
  });
}

export async function removeVideo(offlineUri) {
  await withStorage((s) => s.remove(offlineUri));
}
