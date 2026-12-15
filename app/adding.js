// Adding videos: files picked on the device (stored: importVideo), one or
// several, or videos on the shelf in Google Drive to choose from (streamed:
// addFromShelf). Also which folder is the shelf.
import { isContainer, titleOf } from './vendor/shelfvideo-1.0.0/shelfvideo.js';
import {
  listFolder, topFolders, driveInfo, driveSource,
} from './drive.js';
import { addFromShelf, savedShelf, saveShelf } from './shelf.js';
import { state, $, update, refreshLibrary } from './state.js';
import { startJob, endJob, onJobProgress } from './jobs.js';

// Several files picked at once: added one after another; a bad file doesn't
// stop the rest, and the summary names what failed.
async function importSeveral(items, sourceOf, add) {
  const total = items.length;
  let added = 0;
  const failed = [];
  const job = startJob(`Adding ${total} videos…`);
  for (const [i, item] of items.entries()) {
    if (!isContainer(item.name)) {
      failed.push(`${item.name} (not a .shelfvideo file)`);
      continue;
    }
    const name = titleOf(item.name);
    Object.assign(job, { progress: 0, message: `Adding ${i + 1} of ${total}: ${name}…` });
    update();
    try {
      await add(sourceOf(item), onJobProgress(job));
      added += 1;
    } catch (e) {
      failed.push(`${name} (${e.message})`);
    }
    await refreshLibrary();
    update();
  }
  const summary = `Added ${added} of ${total} videos.`;
  if (failed.length) endJob(job, 'error', `${summary} Couldn't add: ${failed.join('; ')}.`);
  else endJob(job, 'done', summary);
}

const NO_FOLDERS = 'This Google account has no folders. Share the folder with your videos with it, then try again.';

// Which folder is the shelf: the account's top folders to tap one of, or the
// only one without asking when `unasked`. Kept; null when cancelled, or when
// the account has no folders (the job says so).
async function askShelf(job, unasked) {
  const folders = await topFolders();
  if (!folders.length) {
    endJob(job, 'error', NO_FOLDERS);
    return null;
  }
  const folder = unasked && folders.length === 1
    ? folders[0]
    : await new Promise((resolve) => { state.choosingShelf = { folders, resolve }; update(); });
  if (folder) saveShelf(folder);
  return folder;
}

// This device's shelf, asked for when there is none yet or it is gone from
// Google Drive (then always asked: the account may hold another folder).
async function theShelf(job) {
  const shelf = savedShelf();
  if (shelf && !(await driveInfo(shelf.id)).gone) return shelf;
  if (shelf) {
    saveShelf(null);
    endJob(job, 'error', `The shelf "${shelf.name}" is no longer in Google Drive. Choose the shelf again.`);
  }
  return askShelf(job, !shelf);
}

/**
 * Signed in: "Add from Google Drive" lists every video on this device's shelf
 * (asking which folder it is when needed) to choose from: new ones ticked,
 * titles already there greyed out. With `change` ("Change shelf" in settings),
 * only asks which folder is the shelf.
 */
export async function openShelf(change) {
  const job = startJob('Looking in Google Drive…');
  let where = 'the folders in Google Drive';
  try {
    const shelf = change ? await askShelf(job, false) : await theShelf(job);
    if (!shelf || change) {
      if (job.phase === 'storing') state.jobs = state.jobs.filter((j) => j !== job);
      return update();
    }
    where = `the shelf "${shelf.name}"`;
    Object.assign(job, { phase: 'storing', message: `Looking in "${shelf.name}"…` });
    update();
    const found = await listFolder(shelf);
    if (!found.length) return endJob(job, 'error', `There are no .shelfvideo files in "${shelf.name}".`);
    state.jobs = state.jobs.filter((j) => j !== job); // the list takes over
    const titles = new Set(state.library.map((c) => c.appMetadata.title));
    const items = found.map((doc) => {
      const name = titleOf(doc.name);
      return { doc, name, inLibrary: titles.has(name), ticked: !titles.has(name) };
    }).sort((a, b) => a.inLibrary - b.inLibrary || a.name.localeCompare(b.name, undefined, { numeric: true }));
    state.choosing = { title: `Add from "${shelf.name}"`, from: ` from "${shelf.name}"`, items };
    update();
  } catch (e) {
    endJob(job, 'error', `Couldn't list ${where}: ${e.message}`);
  }
}

// "Which folder is your shelf?": a button per folder, and Cancel.
export function renderChoosingShelf(s) {
  $('shelf-choose').hidden = !s.choosingShelf;
  if (!s.choosingShelf) return;
  $('shelf-choose').querySelector('[data-role="shelf-list"]').replaceChildren(...s.choosingShelf.folders.map((folder) => {
    const li = document.createElement('li');
    li.dataset.testid = 'shelf-choose-item';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = folder.name;
    button.addEventListener('click', () => onShelfChosen(folder));
    li.append(button);
    return li;
  }));
}

/** A folder tapped as the shelf; null: Cancel. */
export function onShelfChosen(folder) {
  const { resolve } = state.choosingShelf;
  state.choosingShelf = null;
  update();
  resolve(folder);
}

// The list of the shelf's videos: tick, untick, then add the ticked ones. The
// new ones come first; those already in the library follow under a heading.
export function renderChoosing(s) {
  $('drive-choose').hidden = !s.choosing;
  if (!s.choosing) return;
  const { title, items } = s.choosing;
  const fresh = items.filter((i) => !i.inLibrary);
  const ticked = fresh.filter((i) => i.ticked).length;
  $('drive-choose').querySelector('[data-role="choose-title"]').textContent = title;
  const rows = items.map((item) => {
    const li = document.createElement('li');
    li.dataset.testid = 'drive-choose-item';
    li.dataset.state = item.inLibrary ? 'in-library' : 'new';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.testid = 'drive-choose-box';
    box.checked = item.ticked;
    box.disabled = item.inLibrary;
    box.addEventListener('change', () => { item.ticked = box.checked; update(); });
    const name = document.createElement('span');
    name.textContent = item.name;
    label.append(box, name);
    li.append(label);
    return li;
  });
  const added = items.length - fresh.length;
  if (added) {
    const heading = document.createElement('li');
    heading.dataset.testid = 'drive-choose-added-heading';
    heading.className = 'choose-heading';
    heading.textContent = `Already in the library (${added})`;
    rows.splice(fresh.length, 0, heading);
  }
  $('drive-choose').querySelector('[data-role="choose-list"]').replaceChildren(...rows);
  $('drive-choose-toggle').textContent = ticked === fresh.length ? 'Untick all' : 'Tick all';
  $('drive-choose-add').textContent = `Add ${ticked}`;
  $('drive-choose-add').disabled = ticked === 0;
}

export function onChooseToggle() {
  const fresh = state.choosing.items.filter((i) => !i.inLibrary);
  const tick = !fresh.every((i) => i.ticked);
  for (const item of fresh) item.ticked = tick;
  update();
}

export function onChooseCancel() {
  state.choosing = null;
  update();
}

// What couldn't be added, in order: those that failed for the same reason
// (e.g. no access) named together after it, once; any other with its message.
function notAdded(failed) {
  const sentences = [];
  const byReason = new Map(); // reason -> names
  for (const { name, error } of failed) {
    if (!error.reason) {
      sentences.push(() => `Couldn't add: ${name} (${error.message}).`);
      continue;
    }
    if (!byReason.has(error.reason)) {
      const names = [];
      byReason.set(error.reason, names);
      sentences.push(() => `Couldn't add ${names.length} video${names.length === 1 ? '' : 's'}, ${error.reason}: ${names.join(', ')}.`);
    }
    byReason.get(error.reason).push(name);
  }
  return sentences.map((s) => s());
}

// Add the ticked videos, one after another, in one row. Stops at the first
// that fails because the sign-in ran out or the connection was lost.
export async function onChooseAdd() {
  const { items, from } = state.choosing;
  state.choosing = null;
  const chosen = items.filter((i) => i.ticked);
  const skipped = items.filter((i) => i.inLibrary).length;
  let added = 0;
  let stopped = null;
  const failed = [];
  const job = startJob('Adding…');
  for (const [i, { doc, name }] of chosen.entries()) {
    Object.assign(job, { progress: i / chosen.length, message: `Adding ${i + 1} of ${chosen.length}: ${name}…` });
    update();
    try {
      await addFromShelf(driveSource({ id: doc.id, name: doc.name, size: Number(doc.sizeBytes) }));
      added += 1;
    } catch (e) {
      if (e.stopsAdding) {
        stopped = e;
        break;
      }
      failed.push({ name, error: e }); // also a title already there under another file name
    }
    await refreshLibrary();
  }
  const summary = `Added ${added} of ${chosen.length} videos${from}${skipped ? ` (${skipped} already in the library)` : ''}.`;
  const problems = [
    ...notAdded(failed),
    ...(stopped ? [`Stopped: ${stopped.message}. Add from Google Drive again to add the rest.`] : []),
  ];
  if (problems.length) endJob(job, 'error', [summary, ...problems].join(' '));
  else endJob(job, 'done', summary);
}

// Files picked on the device (stored: importVideo); sourceOf(item) gives its
// byte source.
export async function importItems(items, sourceOf, add) {
  if (items.length > 1) return importSeveral(items, sourceOf, add);
  const job = startJob('Adding video…');
  try {
    const stored = await add(sourceOf(items[0]), onJobProgress(job));
    endJob(job, 'done', `Added "${stored.appMetadata.title}".`);
  } catch (e) {
    endJob(job, 'error', `Couldn't add the video: ${e.message}`);
  }
  await refreshLibrary();
  update();
}
