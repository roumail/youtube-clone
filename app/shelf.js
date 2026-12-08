// Streamed videos follow the shelf, which is organised in Google Drive: a
// video's title is its file name, and its series (`folder`) is the folder
// that holds it directly in the shelf, however deep. The shelf is a top
// folder the account can see (in My Drive, or shared with it), chosen once on
// this device (savedShelf). Drive is
// asked when a video is added and after each Google sign-in, which is also
// when videos gone from Drive leave the library. Whatever Drive can't answer
// for keeps its name and place.
import { driveInfo } from './drive.js';
import { addStreamed } from './library.js';
import { saveStreamed, hideStreamed } from './streamed.js';
import { state, refreshLibrary, streamsNow } from './state.js';
import { titleOf } from './vendor/shelfvideo-1.0.0/shelfvideo.js';

// Drive's answers for one pass, each file or folder asked once.
function asking() {
  const answers = new Map();
  return (id) => {
    if (!answers.has(id)) answers.set(id, driveInfo(id));
    return answers.get(id);
  };
}

// The folders above a file, nearest first, up to the top one the account can
// see; null if Drive can't answer for one of them.
async function foldersAbove(info, ask) {
  const chain = [];
  for (let id = info.parents?.[0]; id; id = chain.at(-1).parents?.[0]) {
    const folder = await ask(id);
    if (!folder.name) return null;
    chain.push(folder);
  }
  return chain;
}

// Brings one streamed video up to date with Drive. True if it is gone from
// Drive (deleted, or in its trash).
async function follow(c, ask, myDrive) {
  const info = await ask(c.file.id);
  if (info.gone || info.trashed) return true;
  const chain = info.name && await foldersAbove(info, ask);
  if (!chain) return false;
  const shelf = chain.filter((f) => f.id !== myDrive); // up to the shelf, which is last
  await saveStreamed({
    offlineUri: c.offlineUri,
    file: { ...c.file, name: info.name },
    appMetadata: { ...c.appMetadata, title: titleOf(info.name) },
    folder: shelf.at(-2)?.name ?? null,
  });
  return false;
}

/** Add a video from Google Drive as streamed, in its place on the shelf. */
export async function addFromShelf(source) {
  const entry = await addStreamed(source);
  const ask = asking();
  await follow(entry, ask, (await ask('root')).id);
  return entry;
}

/**
 * Brings every streamed video up to date with Drive, after a sign-in. Those
 * gone from Drive are hidden, as Remove does, unless downloaded: a download
 * plays without Drive. Returns the hidden ones.
 */
export async function followShelf() {
  const ask = asking();
  const myDrive = (await ask('root')).id;
  const streamed = state.library.filter((c) => c.playsFrom === 'drive');
  const gone = await Promise.all(streamed.map((c) => follow(c, ask, myDrive)));
  const hidden = streamed.filter((c, i) => gone[i] && streamsNow(c));
  for (const c of hidden) await hideStreamed(c.offlineUri);
  await refreshLibrary();
  return hidden;
}

// This device's shelf, { id, name }: the folder "Add from Google Drive" lists,
// chosen once (adding.js) and kept, also after closing the app.
const SHELF = 'kids-shelf';
/** This device's shelf, or null before one is chosen. */
export const savedShelf = () => JSON.parse(localStorage.getItem(SHELF));
/** Keeps folder as this device's shelf; null forgets it. */
export function saveShelf(folder) {
  if (folder) localStorage.setItem(SHELF, JSON.stringify({ id: folder.id, name: folder.name }));
  else localStorage.removeItem(SHELF);
}
