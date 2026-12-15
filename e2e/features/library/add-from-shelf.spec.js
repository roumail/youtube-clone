// Feature: Add from the shelf — "Add from Google Drive" (behind Face ID) signs
// in to Google and lists every .shelfvideo on this device's shelf (the folder
// chosen in choose-shelf.spec.js), in it and its subfolders, in title order,
// each with a box to tick. Google's Picker is no longer used: the app lists the
// shelf itself, and google.json holds only the client ID.
// The new videos come first, all ticked; titles already in the catalogue
// follow under "Already in the library (N)", greyed out, and can't be ticked.
// "Untick all" / "Tick all" switches every new one. "Add N" adds the ticked
// ones as streamed, one after another (only their title and poster are read);
// Cancel adds nothing. Other files are left out.
// Adding stops at the first video that fails because the Google sign-in ran
// out or the connection to Google Drive was lost, and says so once: adding
// again adds the rest (what was added is greyed out). Videos that can't be
// added for the same other reason are named together after that reason.
// After Face ID, a Google sign-in that is due opens on a tap on "Continue"
// (unlock.spec.js); signed in already, the list opens straight away.
// Google is faked at the network boundary (fakeGoogle in e2e/support.js): the
// account's only folder is the shelf, "Kids Library", so it is used without
// asking; fakeGoogle's third argument maps a folder on the shelf to the files
// in it, and files in no folder sit directly on the shelf. Not @ipad: once the
// service worker controls the page, Playwright's WebKit can't intercept the
// Drive requests, so they would reach the real Google.
import {
  test, expect, goto, openVideo, startPlaying, fixtureContainer, fixtureParts, fakeGoogle, tapContinue, signInDue,
} from '../../support.js';

const files = () => ({
  'Show - S01E01 - First.shelfvideo': fixtureContainer('Show - S01E01 - First'),
  'Show - S01E02 - Second.shelfvideo': fixtureContainer('Show - S01E02 - Second'),
  'Show - S01E03.shelfvideo': fixtureContainer('Show - S01E03'),
  'tiny.shelfvideo': fixtureContainer('tiny'),
  'notes.txt': fixtureContainer('tiny'),
});

// The shelf: a "Show" folder with a season subfolder; "tiny" sits directly on the shelf.
const folders = {
  Show: ['Show - S01E01 - First.shelfvideo', 'notes.txt'],
  'Show/Season 1 extras': ['Show - S01E02 - Second.shelfvideo', 'Show - S01E03.shelfvideo'],
};

const list = (page) => page.getByTestId('drive-choose');
const item = (page, title) => page.getByTestId('drive-choose-item').filter({ hasText: title });
const box = (page, title) => item(page, title).getByTestId('drive-choose-box');
const addButton = (page) => page.getByTestId('drive-choose-add');
const status = (page) => page.getByTestId('import-status');

// Tap "Add from Google Drive" (Face ID passes); when a sign-in is due, tap "Continue".
async function openShelf(page) {
  const signingIn = await signInDue(page);
  await page.getByTestId('add-from-drive-button').click();
  if (signingIn) await tapContinue(page);
}

// Open the shelf and add everything new on it (as listed, all ticked).
async function addAll(page) {
  await openShelf(page);
  await addButton(page).click();
}

test.describe('Feature: Add from the shelf', () => {
  test('Scenario: adding from Google Drive needs Face ID', async ({ page, setUp, faceId }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the library is shown', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I tap "Add from Google Drive" and Face ID fails', async () => {
      await faceId.willFail();
      await page.getByTestId('add-from-drive-button').click();
    });
    await test.step('Then the unlock prompt shows, and Google sign-in was never asked', async () => {
      await expect(page.getByTestId('unlock-prompt')).toHaveAttribute('data-mode', 'unlock');
      expect(await google.signIns()).toBe(0);
    });
  });

  test('Scenario: with google.json holding only the client ID, "Add from Google Drive" shows, and Google\'s Picker is never loaded', async ({ page, setUp }) => {
    const pickerScripts = [];
    page.on('request', (r) => { if (r.url().startsWith('https://apis.google.com/')) pickerScripts.push(r.url()); });
    await fakeGoogle(page, files(), folders); // its google.json holds only the client ID
    await test.step('Given the site\'s google.json holds only the client ID', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I open the shelf', async () => {
      await openShelf(page);
    });
    await test.step('Then its videos are listed, and nothing was loaded from apis.google.com', async () => {
      await expect(list(page)).toBeVisible();
      expect(pickerScripts).toEqual([]);
    });
  });

  test('Scenario: sign in, and every .shelfvideo on the shelf is listed, all ticked; "Add 4" adds them as streamed', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the catalogue is empty', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I tap "Add from Google Drive", pass Face ID, tap "Continue" and sign in', async () => {
      await openShelf(page);
    });
    await test.step('Then the 4 videos on the shelf, its folders and subfolders, are listed in title order, all ticked, and the other file is left out; with none in the catalogue, there is no "Already in the library" heading', async () => {
      await expect(page.getByTestId('drive-choose-item')).toHaveText([
        /Show - S01E01 - First/, /Show - S01E02 - Second/, /Show - S01E03/, /tiny/,
      ]);
      for (const b of await page.getByTestId('drive-choose-box').all()) await expect(b).toBeChecked();
      await expect(page.getByTestId('drive-choose-added-heading')).toHaveCount(0);
      await expect(addButton(page)).toHaveText('Add 4');
      expect(google.bytesRead()).toBe(0);
    });
    await test.step('When I tap "Add 4"', async () => {
      await addButton(page).click();
    });
    await test.step('Then they are added, streaming from Google Drive', async () => {
      await expect(status(page)).toHaveText('Added 4 of 4 videos from "Kids Library".');
      await expect(page.getByTestId('library-item').filter({ hasText: 'tiny' })).toHaveAttribute('data-plays-from', 'drive');
      await expect(page.getByTestId('series-item').filter({ hasText: 'Show' })).toContainText('3 episodes');
    });
  });

  test('Scenario: only the ticked videos are added', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the shelf is listed', async () => {
      await goto(page, '#/library');
      await openShelf(page);
      await expect(list(page)).toBeVisible();
    });
    await test.step('When I untick "S01E02" and "tiny", and tap "Add 2"', async () => {
      await box(page, 'S01E02').uncheck();
      await box(page, 'tiny').uncheck();
      await expect(addButton(page)).toHaveText('Add 2');
      await addButton(page).click();
    });
    await test.step('Then only "S01E01" and "S01E03" are added', async () => {
      await expect(status(page)).toHaveText('Added 2 of 2 videos from "Kids Library".');
      await page.getByTestId('series-item').filter({ hasText: 'Show' }).tap();
      await expect(page.getByTestId('episode-item')).toHaveText([/S01E01/, /S01E03/]);
      expect(google.bytesRead('tiny.shelfvideo')).toBe(0);
    });
  });

  test('Scenario: "Untick all", then ticking one, adds just that one', async ({ page, setUp }) => {
    await fakeGoogle(page, files(), folders);
    await test.step('Given the shelf is listed', async () => {
      await goto(page, '#/library');
      await openShelf(page);
    });
    await test.step('When I tap "Untick all"', async () => {
      await page.getByTestId('drive-choose-toggle').click();
    });
    await test.step('Then nothing is ticked, "Add" can\'t be tapped, and the switch reads "Tick all"', async () => {
      for (const b of await page.getByTestId('drive-choose-box').all()) await expect(b).not.toBeChecked();
      await expect(addButton(page)).toBeDisabled();
      await expect(page.getByTestId('drive-choose-toggle')).toHaveText('Tick all');
    });
    await test.step('When I tick "tiny" and tap "Add 1"', async () => {
      await box(page, 'tiny').check();
      await addButton(page).click();
    });
    await test.step('Then just that one is added', async () => {
      await expect(status(page)).toHaveText('Added 1 of 1 videos from "Kids Library".');
      await expect(page.getByTestId('library-item').or(page.getByTestId('series-item'))).toHaveCount(1);
    });
  });

  test('Scenario: Cancel adds nothing', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the shelf is listed', async () => {
      await goto(page, '#/library');
      await openShelf(page);
      await expect(list(page)).toBeVisible();
    });
    await test.step('When I tap Cancel', async () => {
      await page.getByTestId('drive-choose-cancel').click();
    });
    await test.step('Then the list closes, nothing is added, and nothing of the videos was read', async () => {
      await expect(list(page)).toBeHidden();
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
      await expect(status(page)).toHaveCount(0);
      expect(google.bytesRead()).toBe(0);
    });
  });

  test('Scenario: a video added from the shelf plays after Face ID', async ({ page, setUp }) => {
    await fakeGoogle(page, files(), folders);
    await test.step('Given the shelf was added', async () => {
      await goto(page, '#/library');
      await addAll(page);
      await expect(status(page)).toHaveAttribute('data-import', 'done');
    });
    await test.step('When I open "tiny" and play with Face ID', async () => {
      await openVideo(page, 'tiny');
      await startPlaying(page);
    });
    await test.step('Then it plays', async () => {
      await expect(page.getByTestId('screen-player')).toHaveAttribute('data-state', 'playing');
    });
  });

  test('Scenario: titles already in the catalogue are listed after the new ones, greyed out, and only what is new is added, without reading them', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given "S01E01" is already in the catalogue, added from the shelf', async () => {
      await goto(page, '#/library');
      await openShelf(page);
      await page.getByTestId('drive-choose-toggle').click();
      await box(page, 'S01E01').check();
      await addButton(page).click();
      await expect(status(page)).toHaveAttribute('data-import', 'done');
    });
    await test.step('When I tap "Add from Google Drive" again', async () => {
      const readBefore = google.bytesRead('Show - S01E01 - First.shelfvideo');
      await openShelf(page);
      expect(google.bytesRead('Show - S01E01 - First.shelfvideo')).toBe(readBefore);
    });
    await test.step('Then the 3 new ones are listed first, in title order, and "S01E01" follows under "Already in the library (1)"', async () => {
      await expect(page.getByTestId('drive-choose-item')).toHaveText([
        /Show - S01E02 - Second/, /Show - S01E03/, /tiny/, /Show - S01E01 - First/,
      ]);
      await expect(page.getByTestId('drive-choose-added-heading')).toHaveText('Already in the library (1)');
      await expect(page.locator('[data-testid="drive-choose-added-heading"] + [data-testid="drive-choose-item"]')).toContainText('S01E01');
    });
    await test.step('And "S01E01" is greyed out, unticked, and can\'t be ticked; "Add 3" counts the other 3', async () => {
      await expect(item(page, 'S01E01')).toHaveAttribute('data-state', 'in-library');
      await expect(box(page, 'S01E01')).not.toBeChecked();
      await expect(box(page, 'S01E01')).toBeDisabled();
      await expect(addButton(page)).toHaveText('Add 3');
    });
    await test.step('And "Add 3" adds the other 3, saying the one already there was left out', async () => {
      await addButton(page).click();
      await expect(status(page).last()).toHaveText('Added 3 of 3 videos from "Kids Library" (1 already in the library).');
    });
  });

  test('Scenario: a shelf with no .shelfvideo on it says so and adds nothing', async ({ page, setUp }) => {
    await fakeGoogle(page, { 'notes.txt': fixtureContainer('tiny') });
    await test.step('Given the shelf holds no .shelfvideo', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I tap "Add from Google Drive"', async () => {
      await openShelf(page);
    });
    await test.step('Then it says the shelf has no .shelfvideo files, and nothing is added', async () => {
      await expect(status(page)).toHaveText('There are no .shelfvideo files in "Kids Library".');
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
    });
  });

  test('Scenario: videos that cannot be added for the same reason are named together, once', async ({ page, setUp }) => {
    const broken = 'Show - S01E04 - Broken.shelfvideo'; // a photo renamed to .shelfvideo
    const google = await fakeGoogle(page, { ...files(), [broken]: fixtureParts('tiny')[3] },
      { ...folders, Show: [...folders.Show, broken] });
    await test.step('Given two videos on the shelf can no longer be read, and one is not a real .shelfvideo', async () => {
      await goto(page, '#/library');
      google.deny('Show - S01E02 - Second.shelfvideo');
      google.deny('Show - S01E03.shelfvideo');
    });
    await test.step('When I add all 5', async () => {
      await addAll(page);
    });
    await test.step('Then the other 2 are added; the shared reason is given once, naming both, and the other failure with its own', async () => {
      await expect(status(page)).toHaveText(
        'Added 2 of 5 videos from "Kids Library". Couldn\'t add 2 videos, no access in Google Drive: Show - S01E02 - Second, Show - S01E03.'
        + ' Couldn\'t add: Show - S01E04 - Broken (Show - S01E04 - Broken.shelfvideo isn\'t a readable .shelfvideo file).',
      );
    });
  });

  test('Scenario: if the Google sign-in runs out while adding, adding stops and says so once', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, files(), folders);
    let release;
    await test.step('Given the shelf is being added, at its second video', async () => {
      await goto(page, '#/library');
      release = google.holdReads('Show - S01E02 - Second.shelfvideo');
      await addAll(page);
      await expect(status(page)).toContainText('Adding 2 of 4');
    });
    await test.step('When the hour passes (the phone was locked) and Google refuses the sign-in', async () => {
      await page.clock.fastForward('01:00:00');
      await google.signInRunsOut();
      release();
    });
    await test.step('Then adding stops after the first, and says once why and what to do', async () => {
      await expect(status(page)).toHaveAttribute('data-import', 'error');
      await expect(status(page)).toHaveText(
        'Added 1 of 4 videos from "Kids Library". Stopped: the Google sign-in ran out. Add from Google Drive again to add the rest.',
      );
    });
    await test.step('And adding again lists the one added greyed out, and adds the other 3', async () => {
      await openShelf(page);
      await expect(item(page, 'Show - S01E01 - First')).toHaveAttribute('data-state', 'in-library');
      await addButton(page).click();
      await expect(status(page).last()).toHaveText('Added 3 of 3 videos from "Kids Library" (1 already in the library).');
    });
  });

  test('Scenario: if the connection to Google Drive is lost while adding, adding stops, says so once, and leaves nothing half-added', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the first video on the shelf can no longer be read, and the connection drops at the second', async () => {
      await goto(page, '#/library');
      google.deny('Show - S01E01 - First.shelfvideo');
      google.dropConnection('Show - S01E02 - Second.shelfvideo');
    });
    await test.step('When I add all 4', async () => {
      await addAll(page);
    });
    await test.step('Then adding stops at the second, names the first, and says once why and what to do', async () => {
      await expect(status(page)).toHaveText(
        'Added 0 of 4 videos from "Kids Library". Couldn\'t add 1 video, no access in Google Drive: Show - S01E01 - First.'
        + ' Stopped: the connection to Google Drive was lost. Add from Google Drive again to add the rest.',
      );
    });
    await test.step('And nothing is left behind, even after a reload', async () => {
      await page.reload();
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
    });
  });

  test('Scenario: if the shelf cannot be listed, it says so and adds nothing', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the connection to Google Drive drops when the shelf is listed', async () => {
      await goto(page, '#/library');
      google.dropConnection('Kids Library');
    });
    await test.step('When I tap "Add from Google Drive"', async () => {
      await openShelf(page);
    });
    await test.step('Then it says the connection was lost, and nothing is added', async () => {
      await expect(status(page)).toHaveText('Couldn\'t list the shelf "Kids Library": the connection to Google Drive was lost');
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
    });
  });

  test('Scenario: cancelling the Google sign-in adds nothing', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the library is empty', async () => {
      await goto(page, '#/library');
      await google.signInWillBeCancelled();
    });
    await test.step('When I tap "Add from Google Drive", pass Face ID, tap "Continue" and close the Google sign-in', async () => {
      await openShelf(page);
    });
    await test.step('Then no list opens, nothing is added and nothing was downloaded', async () => {
      await expect(list(page)).toBeHidden();
      await expect(status(page)).toHaveCount(0);
      expect(google.bytesRead()).toBe(0);
    });
  });

  test('Scenario: a second add in the same session does not ask to sign in again', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given I signed in and closed the list', async () => {
      await goto(page, '#/library');
      await openShelf(page);
      await page.getByTestId('drive-choose-cancel').click();
    });
    await test.step('When I tap "Add from Google Drive" again', async () => {
      await page.getByTestId('add-from-drive-button').click();
    });
    await test.step('Then the list opens without "Continue", and I signed in only once', async () => {
      await expect(list(page)).toBeVisible();
      await expect(page.getByTestId('unlock-continue-button')).toBeHidden();
      expect(await google.signIns()).toBe(1);
    });
  });

  test('Scenario: an hour later, adding from Google Drive asks to sign in again', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given I signed in and closed the list, and an hour has passed', async () => {
      await goto(page, '#/library');
      await openShelf(page);
      await page.getByTestId('drive-choose-cancel').click();
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When I tap "Add from Google Drive"', async () => {
      await openShelf(page);
    });
    await test.step('Then I am asked to sign in again, and the list opens', async () => {
      await expect(list(page)).toBeVisible();
      expect(await google.signIns()).toBe(2);
    });
  });

  test('Scenario: a video added from the shelf keeps working after the hour, through the usual sign-in', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, files(), folders);
    await test.step('Given the shelf was added, and an hour has passed', async () => {
      await goto(page, '#/library');
      await addAll(page);
      await expect(status(page)).toHaveAttribute('data-import', 'done');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When I open "tiny" and play with Face ID', async () => {
      await openVideo(page, 'tiny');
      await startPlaying(page);
    });
    await test.step('Then it signed in again on the opening tap, and plays', async () => {
      expect(await google.signIns()).toBe(2);
    });
  });
});
