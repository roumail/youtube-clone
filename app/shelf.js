// Streamed videos follow the shelf, which is organised in Google Drive: a
// video's title is its file name, and its series (`folder`) is the folder
// that holds it directly in the shelf, however deep. The shelf is the top
// folder the account can see; under My Drive, the first folder in it. Drive is
// asked when a video is added and after each Google sign-in, which is also
// when videos gone from Drive leave the library. Whatever Drive can't answer
// for keeps its name and place.
import { driveInfo } from './drive.js';
import { addStreamed } from './library.js';
import { saveStreamed, hideStreamed } from './streamed.js';
import { state, refreshLibrary, streamsNow } from './state.js';
import { CONTAINER_EXT } from './local-scheme.js';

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
    appMetadata: { ...c.appMetadata, title: info.name.slice(0, -CONTAINER_EXT.length) },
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
