// Feature: One row per add or download — every add (picked files, or from the
// shelf in Google Drive) and every download shows its own row in the library: its
// message, its progress and, for a download, its own Cancel. Several can run
// at once without overwriting each other. A finished row clears itself after a
// while; a row that failed stays longer, so it can be read.
// A row is data-testid="import-status" (data-import: storing, done, error or
// cancelled); its progress bar and Cancel are inside it. With nothing running
// or recently finished there is no row.
// Google is faked at the network boundary. Not @ipad, for the same reason as
// add-from-shelf.spec.js.
import {
  test, expect, goto, fixtureContainer, fakeGoogle, downloadVideos, streamFromShelf,
} from '../../support.js';

const shelf = () => ({
  'Show - S01E01 - First.shelfvideo': fixtureContainer('Show - S01E01 - First'),
  'Show - S01E02 - Second.shelfvideo': fixtureContainer('Show - S01E02 - Second'),
  'tiny.shelfvideo': fixtureContainer('tiny'),
  'medium.shelfvideo': fixtureContainer('medium'),
});
const folders = { Show: ['Show - S01E01 - First.shelfvideo', 'Show - S01E02 - Second.shelfvideo'] };

const rows = (page) => page.getByTestId('import-status');
const row = (page, text) => rows(page).filter({ hasText: text });
const item = (page, title) => page.getByTestId('library-item').filter({ hasText: title });

// From the shelf's list after Face ID; the first time, the Google sign-in is
// due, so "Continue" is tapped for it (unlock.spec.js). Returns its row.
const addFromDrive = (page, google, ...names) => streamFromShelf(page, ...names);
const ONE = 'Added 1 of 1 videos from "Kids Library".';

// From the selection bar, after Face ID; signed in already (by the add), so no "Continue".
const download = downloadVideos;

test.describe('Feature: One row per add or download', () => {
  test('Scenario: with nothing added or downloaded, there is no row', async ({ page, setUp }) => {
    await test.step('Given the library is shown', async () => {
      await goto(page, '#/library');
    });
    await test.step('Then there is no row', async () => {
      await expect(rows(page)).toHaveCount(0);
    });
  });

  test('Scenario: two adds from Google Drive at once each get their own row', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shelf(), folders);
    let release;
    await test.step('Given the 2 episodes of "Show" are being added', async () => {
      await goto(page, '#/library');
      release = google.holdReads('Show - S01E01 - First.shelfvideo');
      await addFromDrive(page, google, 'Show - S01E01 - First.shelfvideo', 'Show - S01E02 - Second.shelfvideo');
      await expect(row(page, 'Adding 1 of 2')).toHaveAttribute('data-import', 'storing');
    });
    await test.step('When I add "tiny" from Google Drive meanwhile', async () => {
      await addFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('Then "tiny" has its own row, and the episodes\' row still shows its progress', async () => {
      await expect(row(page, ONE)).toHaveAttribute('data-import', 'done');
      await expect(row(page, 'Adding 1 of 2')).toHaveAttribute('data-import', 'storing');
      await expect(rows(page)).toHaveCount(2);
    });
    await test.step('And when the episodes are added, their row says so', async () => {
      release();
      await expect(row(page, 'Added 2 of 2 videos from "Kids Library".')).toHaveAttribute('data-import', 'done');
      await expect(row(page, ONE)).toBeVisible();
    });
  });

  test('Scenario: an add and a download at once each get their own row', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shelf());
    let release;
    await test.step('Given "medium" is streamed and being downloaded', async () => {
      await goto(page, '#/library');
      await expect(await addFromDrive(page, google, 'medium.shelfvideo')).toHaveText(ONE);
      release = google.holdReads('medium.shelfvideo');
      await download(page, 'medium');
      await expect(row(page, 'Downloading "medium"')).toHaveAttribute('data-import', 'storing');
    });
    let tinyRow;
    await test.step('When I add "tiny" from Google Drive meanwhile', async () => {
      tinyRow = await addFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('Then "tiny" has its own row, and the download\'s row still shows its progress', async () => {
      await expect(tinyRow).toHaveText('Added 1 of 1 videos from "Kids Library" (1 already in the library).');
      await expect(tinyRow).toHaveAttribute('data-import', 'done');
      await expect(row(page, 'Downloading "medium"')).toHaveAttribute('data-import', 'storing');
    });
    await test.step('And when the download is done, its row says so', async () => {
      release();
      await expect(row(page, 'Downloaded "medium".')).toHaveAttribute('data-import', 'done');
      await expect(item(page, 'medium')).toHaveAttribute('data-downloaded', 'true');
    });
  });

  test('Scenario: a finished row clears itself after 10 seconds', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shelf());
    await test.step('Given "tiny" was just added from Google Drive', async () => {
      await goto(page, '#/library');
      await addFromDrive(page, google, 'tiny.shelfvideo');
      await expect(row(page, ONE)).toHaveAttribute('data-import', 'done');
    });
    await test.step('When 9 seconds have passed, its row is still there', async () => {
      await page.clock.runFor(9_000);
      await expect(row(page, ONE)).toBeVisible();
    });
    await test.step('Then after 10 seconds it is gone', async () => {
      await page.clock.runFor(1_000);
      await expect(rows(page)).toHaveCount(0);
    });
  });

  test('Scenario: a row that failed clears itself after a minute', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shelf());
    await test.step('Given adding "tiny" from Google Drive just failed', async () => {
      await goto(page, '#/library');
      google.dropConnection('tiny.shelfvideo');
      await addFromDrive(page, google, 'tiny.shelfvideo');
      await expect(row(page, 'the connection to Google Drive was lost')).toHaveAttribute('data-import', 'error');
    });
    await test.step('When 59 seconds have passed, its row is still there', async () => {
      await page.clock.runFor(59_000);
      await expect(rows(page)).toHaveCount(1);
    });
    await test.step('Then after a minute it is gone', async () => {
      await page.clock.runFor(1_000);
      await expect(rows(page)).toHaveCount(0);
    });
  });
});
