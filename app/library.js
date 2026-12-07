// This device's catalogue: stored videos (a copy in Shaka offline storage, added
// with "Add video") and streamed videos (title and poster only; they play from
// Google Drive, streamed.js).
import {
  readHeader, readPoster, store, listStored, removeStored, titleOf,
} from './vendor/shelfvideo-1.0.0/shelfvideo.js';
import { listStreamed, saveStreamed } from './streamed.js';
import { grouped, byLibraryOrder } from './series.js';

const sizeText = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

// Space is checked against the video's real size (its file). Shaka's own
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
  const usable = await listStored();
  const downloads = new Map(usable.filter((c) => c.appMetadata.downloadOf).map((c) => [c.appMetadata.downloadOf, c.offlineUri]));
  const stored = usable.filter((c) => !c.appMetadata.downloadOf).map((c) => ({ ...c, playsFrom: 'device' }));
  const streamed = (await listStreamed()).map((c) => ({ ...c, playsFrom: 'drive', download: downloads.get(c.offlineUri) }));
  return grouped([...stored, ...streamed]).sort(byLibraryOrder);
}

// No duplicates (owner decision 2026-11-19), refused before anything is
// stored: a video made from the same original (its header's source), even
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
 * Add a video from Google Drive as streamed: reads its header, the part
 * headers and the poster, never the audio or video. Needs no free space. Its
 * title is its file name (shelf.js keeps it up to date, and finds its folder).
 */
export async function addStreamed(source) {
  const { original } = await readHeader(source);
  const title = titleOf(source.name);
  await refuseDuplicate(title, original);
  const entry = {
    offlineUri: `drive:${source.id}`,
    file: { id: source.id, name: source.name, size: source.size },
    appMetadata: { title, poster: await readPoster(source), source: original },
  };
  await saveStreamed(entry);
  return entry;
}

/**
 * Store one prepared video from a byte source: a picked file, or a streamed
 * video's file in Google Drive when downloading it (downloadOf: the streamed
 * entry's URI). Reports progress 0..1. Throws on any failure and leaves nothing
 * behind. Format, duplicates and space are checked from its header and the
 * file's size, before the parts are read.
 */
export async function importVideo(source, onProgress, downloadOf) {
  const { title, original } = await readHeader(source);
  if (!downloadOf) await refuseDuplicate(title, original); // a download belongs to its streamed entry
  await checkSpace(title, source.size);
  const poster = await readPoster(source);
  return store(source, { title, poster, downloadOf, source: original }, onProgress);
}

export async function removeVideo(offlineUri) {
  await removeStored(offlineUri);
}
