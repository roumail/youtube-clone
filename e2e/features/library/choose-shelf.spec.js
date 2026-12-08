// Feature: Choosing the shelf — the folder in Google Drive that "Add from
// Google Drive" lists (add-from-shelf.spec.js). The first add on a device asks
// "Which folder is your shelf?", listing by name the top folders the Google
// account sees: those in its My Drive and those shared with it. Tapping one
// makes it this device's shelf, remembered (also after closing the app) under
// `kids-shelf`, and lists its videos. An account that sees one folder only
// uses it without asking. Settings shows the shelf, and "Change shelf" (or
// "Choose shelf", before there is one) asks again; videos already added stay.
// A shelf that is no longer in Google Drive is asked for again at the next add.
// Without Google Drive set up there is nothing about the shelf in settings
// (settings.spec.js).
// Google is faked at the network boundary (fakeGoogle in e2e/support.js): the
// shelf is "Kids Library"; `otherFolders` adds top folders the account sees
// next to it ({ name: [file names] }), `noFolders` leaves the account none.
// Not @ipad, for the same reason as add-from-shelf.spec.js.
import {
  test, expect, goto, fixtureContainer, fakeGoogle, tapContinue, signInDue,
} from '../../support.js';

const files = () => ({
  'Show - S01E01 - First.shelfvideo': fixtureContainer('Show - S01E01 - First'),
  'tiny.shelfvideo': fixtureContainer('tiny'),
});
// "Show - S01E01" is on the shelf, Kids Library; "tiny" is in the folder "Cartoons".
const folders = { Show: ['Show - S01E01 - First.shelfvideo'] };
const twoFolders = { otherFolders: { Cartoons: ['tiny.shelfvideo'] } };

const chooser = (page) => page.getByTestId('shelf-choose');
const folderChoice = (page, name) => page.getByTestId('shelf-choose-item').filter({ hasText: name });
const videoList = (page) => page.getByTestId('drive-choose');
const shelfSetting = (page) => page.getByTestId('shelf-setting');
const changeShelf = (page) => page.getByTestId('change-shelf-button');
const savedShelf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('kids-shelf')));

// Tap "Add from Google Drive" (Face ID passes); when a sign-in is due, tap "Continue".
async function addFromDrive(page) {
  const signingIn = await signInDue(page);
  await page.getByTestId('add-from-drive-button').click();
  if (signingIn) await tapContinue(page);
}

// Open settings (Face ID passes).
async function openSettings(page) {
  await page.getByTestId('settings-button').click();
  await expect(page.getByTestId('screen-settings')).toHaveAttribute('data-state', 'unlocked');
}

test.describe('Feature: Choosing the shelf', () => {
  test.fixme('Scenario: the first add asks which folder is the shelf, and lists the one tapped', async ({ page, setUp }) => {
    await fakeGoogle(page, files(), folders, twoFolders);
    await test.step('Given the account sees two folders, "Kids Library" and "Cartoons", and no shelf is chosen on this device', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I tap "Add from Google Drive" and sign in', async () => {
      await addFromDrive(page);
    });
    await test.step('Then it asks which folder is the shelf, listing both by name', async () => {
      await expect(chooser(page)).toContainText('Which folder is your shelf?');
      await expect(page.getByTestId('shelf-choose-item')).toHaveText([/Cartoons/, /Kids Library/]);
      await expect(videoList(page)).toBeHidden();
    });
    await test.step('When I tap "Kids Library"', async () => {
      await folderChoice(page, 'Kids Library').click();
    });
    await test.step('Then its videos are listed to add, and it is this device\'s shelf', async () => {
      await expect(chooser(page)).toBeHidden();
      await expect(page.getByTestId('drive-choose-item')).toHaveText([/Show - S01E01 - First/]);
      expect(await savedShelf(page)).toMatchObject({ name: 'Kids Library' });
    });
  });

  test.fixme('Scenario: an account that sees one folder only uses it without asking', async ({ page, setUp }) => {
    await fakeGoogle(page, files(), folders);
    await test.step('Given the account sees only "Kids Library"', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I tap "Add from Google Drive" and sign in', async () => {
      await addFromDrive(page);
    });
    await test.step('Then its videos are listed straight away, and it is this device\'s shelf', async () => {
      await expect(videoList(page)).toBeVisible();
      await expect(chooser(page)).toBeHidden();
      expect(await savedShelf(page)).toMatchObject({ name: 'Kids Library' });
    });
  });

  test.fixme('Scenario: the shelf chosen once is used again, also after closing the app', async ({ page, setUp }) => {
    await fakeGoogle(page, files(), folders, twoFolders);
    await test.step('Given I chose "Kids Library" as the shelf, then closed and reopened the app', async () => {
      await goto(page, '#/library');
      await addFromDrive(page);
      await folderChoice(page, 'Kids Library').click();
      await page.getByTestId('drive-choose-cancel').click();
      await page.reload();
    });
    await test.step('When I tap "Add from Google Drive"', async () => {
      await addFromDrive(page);
    });
    await test.step('Then it lists the videos on "Kids Library" without asking', async () => {
      await expect(videoList(page)).toBeVisible();
      await expect(chooser(page)).toBeHidden();
    });
  });

  test.fixme('Scenario: cancelling the question chooses nothing and adds nothing; the next add asks again', async ({ page, setUp }) => {
    await fakeGoogle(page, files(), folders, twoFolders);
    await test.step('Given I am asked which folder is the shelf', async () => {
      await goto(page, '#/library');
      await addFromDrive(page);
      await expect(chooser(page)).toBeVisible();
    });
    await test.step('When I tap Cancel', async () => {
      await page.getByTestId('shelf-choose-cancel').click();
    });
    await test.step('Then nothing is chosen or added', async () => {
      await expect(chooser(page)).toBeHidden();
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
      expect(await savedShelf(page)).toBeNull();
    });
    await test.step('And the next "Add from Google Drive" asks again', async () => {
      await addFromDrive(page);
      await expect(chooser(page)).toBeVisible();
    });
  });

  test.fixme('Scenario: an account that sees no folder says to share the shelf with it', async ({ page, setUp }) => {
    await fakeGoogle(page, {}, {}, { noFolders: true });
    await test.step('Given the account sees no folder', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I tap "Add from Google Drive" and sign in', async () => {
      await addFromDrive(page);
    });
    await test.step('Then it says so, and nothing is chosen or added', async () => {
      await expect(page.getByTestId('import-status')).toHaveText(
        'This Google account has no folders. Share the folder with your videos with it, then try again.',
      );
      await expect(chooser(page)).toBeHidden();
      expect(await savedShelf(page)).toBeNull();
    });
  });

  test.fixme('Scenario: a shelf no longer in Google Drive is asked for again', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders, twoFolders);
    await test.step('Given "Kids Library" is the shelf', async () => {
      await goto(page, '#/library');
      await addFromDrive(page);
      await folderChoice(page, 'Kids Library').click();
      await page.getByTestId('drive-choose-cancel').click();
    });
    await test.step('When "Kids Library" is deleted from Google Drive (or no longer shared), and I tap "Add from Google Drive"', async () => {
      google.delete('Kids Library');
      await addFromDrive(page);
    });
    await test.step('Then it says so, and asks which folder is the shelf, without it', async () => {
      await expect(page.getByTestId('import-status')).toHaveText('The shelf "Kids Library" is no longer in Google Drive. Choose the shelf again.');
      await expect(page.getByTestId('shelf-choose-item')).toHaveText([/Cartoons/]);
    });
  });

  test.fixme('Scenario: settings shows the shelf, and "Change shelf" chooses another; videos already added stay', async ({ page, setUp }) => {
    await fakeGoogle(page, files(), folders, twoFolders);
    await test.step('Given "Kids Library" is the shelf and "Show - S01E01 - First" was added from it', async () => {
      await goto(page, '#/library');
      await addFromDrive(page);
      await folderChoice(page, 'Kids Library').click();
      await page.getByTestId('drive-choose-add').click();
      await expect(page.getByTestId('import-status')).toHaveAttribute('data-import', 'done');
    });
    await test.step('When I open settings', async () => {
      await openSettings(page);
    });
    await test.step('Then it shows the shelf', async () => {
      await expect(shelfSetting(page)).toHaveText(/^Shelf: Kids Library/);
      await expect(changeShelf(page)).toHaveText('Change shelf');
    });
    await test.step('When I tap "Change shelf" and tap "Cartoons"', async () => {
      await changeShelf(page).click();
      await folderChoice(page, 'Cartoons').click();
    });
    await test.step('Then settings shows "Cartoons", and no list of videos opened', async () => {
      await expect(shelfSetting(page)).toHaveText(/^Shelf: Cartoons/);
      await expect(videoList(page)).toBeHidden();
    });
    await test.step('And "Show - S01E01 - First" is still in the library, and the next add lists "Cartoons"', async () => {
      await page.goto('#/library');
      await expect(page.getByTestId('series-item').filter({ hasText: 'Show' })).toBeVisible();
      await addFromDrive(page);
      await expect(page.getByTestId('drive-choose-item')).toHaveText([/tiny/]);
    });
  });

  test.fixme('Scenario: before any shelf is chosen, settings offers "Choose shelf", which signs in when due', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, files(), folders, twoFolders);
    await test.step('Given no shelf is chosen on this device, and I am not signed in to Google', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I open settings', async () => {
      await openSettings(page);
    });
    await test.step('Then it says no shelf is chosen yet', async () => {
      await expect(shelfSetting(page)).toHaveText(/^Shelf: not chosen yet/);
      await expect(changeShelf(page)).toHaveText('Choose shelf');
    });
    await test.step('When I tap "Choose shelf", sign in and tap "Kids Library"', async () => {
      await changeShelf(page).click();
      await folderChoice(page, 'Kids Library').click();
    });
    await test.step('Then it is the shelf, after one sign-in', async () => {
      await expect(shelfSetting(page)).toHaveText(/^Shelf: Kids Library/);
      expect(await google.signIns()).toBe(1);
    });
  });
});
