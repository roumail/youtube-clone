// Feature: Add from Google Drive — behind Face ID, sign in to Google, pick
// .shelfvideo files in Google's Picker; they are added to this device's
// catalogue and always stream from Google Drive (playing them:
// e2e/features/streaming/). Only their title and poster are kept on the device;
// a copy on the device comes from "Add video" (Files / AirDrop). Several files
// can be picked at once, and folders, choosing which of their videos to add
// (add-folder-from-drive.spec.js).
// After Face ID, a Google sign-in that is due opens on a tap on "Continue"
// (unlock.spec.js); signed in already, the Picker opens straight away.
// Google is faked at the network boundary (fakeGoogle in e2e/support.js). Not @ipad: once the
// service worker controls the page, Playwright's WebKit can't intercept the
// Drive requests, so they would reach the real Google.
import {
  test, expect, goto, openVideo, startPlaying, fixtureContainer, fixtureParts, fakeGoogle,
  tapContinue,
} from '../../support.js';

const shared = () => ({
  'tiny.shelfvideo': fixtureContainer('tiny'),
  'medium.shelfvideo': fixtureContainer('medium'),
  'poster.jpg': fixtureParts('tiny')[3],
});

// Tap "Add from Google Drive" (Face ID passes); when a sign-in is due, tap "Continue".
async function addFromDrive(page, { signingIn = true } = {}) {
  await page.getByTestId('add-from-drive-button').click();
  if (signingIn) await tapContinue(page);
}

test.describe('Feature: Add from Google Drive', () => {
  test('Scenario: adding from Google Drive needs Face ID', async ({ page, setUp, faceId }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the library is shown', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I tap "Add from Google Drive" and Face ID fails', async () => {
      await faceId.willFail();
      await page.getByTestId('add-from-drive-button').click();
    });
    await test.step('Then the unlock prompt shows, and Google sign-in was never asked', async () => {
      await expect(page.getByTestId('unlock-prompt')).toHaveAttribute('data-mode', 'unlock');
      await expect(page.getByTestId('unlock-prompt')).toBeVisible();
      expect(await google.signIns()).toBe(0);
    });
  });

  test('Scenario: sign in, pick "tiny.shelfvideo", and it is added as streamed and plays', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the library is empty', async () => {
      await goto(page, '#/library');
      await google.willPick('tiny.shelfvideo');
    });
    await test.step('When I tap "Add from Google Drive", pass Face ID, tap "Continue", sign in and pick "tiny.shelfvideo"', async () => {
      await addFromDrive(page);
    });
    await test.step('Then "tiny" is added, marked as streaming from Google Drive', async () => {
      await expect(page.getByTestId('import-status')).toHaveText('Added "tiny".');
      await expect(page.getByTestId('library-item').filter({ hasText: 'tiny' })).toHaveAttribute('data-plays-from', 'drive');
    });
    await test.step('And it plays after Face ID', async () => {
      await openVideo(page, 'tiny');
      await startPlaying(page);
    });
  });

  test('Scenario: picking several videos adds them one after another', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the library is empty', async () => {
      await goto(page, '#/library');
      await google.willPick('tiny.shelfvideo', 'medium.shelfvideo');
    });
    await test.step('When I pick "tiny.shelfvideo" and "medium.shelfvideo" in the Picker', async () => {
      await addFromDrive(page);
    });
    await test.step('Then both are added', async () => {
      await expect(page.getByTestId('import-status')).toHaveText('Added 2 of 2 videos.');
      await expect(page.getByTestId('library-item')).toHaveCount(2);
    });
  });

  test('Scenario: a second add in the same session does not ask to sign in again', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given I signed in and added "tiny"', async () => {
      await goto(page, '#/library');
      await google.willPick('tiny.shelfvideo');
      await addFromDrive(page);
      await expect(page.getByTestId('import-status')).toHaveText('Added "tiny".');
    });
    await test.step('When I add "medium.shelfvideo" from Google Drive', async () => {
      await google.willPick('medium.shelfvideo');
      await addFromDrive(page, { signingIn: false });
    });
    await test.step('Then it is added without "Continue", and I signed in only once', async () => {
      await expect(page.getByTestId('unlock-continue-button')).toBeHidden();
      await expect(page.getByTestId('import-status').filter({ hasText: 'medium' })).toHaveText('Added "medium".');
      expect(await google.signIns()).toBe(1);
    });
  });

  test('Scenario: cancelling the Google sign-in adds nothing', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the library is empty', async () => {
      await goto(page, '#/library');
      await google.signInWillBeCancelled();
    });
    await test.step('When I tap "Add from Google Drive", pass Face ID, tap "Continue" and close the Google sign-in', async () => {
      await addFromDrive(page);
    });
    await test.step('Then nothing is added and nothing was downloaded', async () => {
      await expect(page.getByTestId('import-status')).toHaveCount(0);
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
      expect(google.bytesRead()).toBe(0);
    });
  });

  test('Scenario: closing the Picker without picking adds nothing', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the library is empty', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I sign in and close the Picker without picking', async () => {
      await addFromDrive(page);
      await expect.poll(() => google.signIns()).toBe(1);
    });
    await test.step('Then nothing is added and nothing was downloaded', async () => {
      await expect(page.getByTestId('import-status')).toHaveCount(0);
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
      expect(google.bytesRead()).toBe(0);
    });
  });

  test('Scenario: a picked file that is not a .shelfvideo is refused by name', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the library is empty', async () => {
      await goto(page, '#/library');
      await google.willPick('poster.jpg');
    });
    await test.step('When I pick "poster.jpg"', async () => {
      await addFromDrive(page);
    });
    await test.step('Then it is refused by name, nothing is added and nothing was downloaded', async () => {
      await expect(page.getByTestId('import-status')).toHaveText("Couldn't add the video: poster.jpg isn't a .shelfvideo file");
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
      expect(google.bytesRead()).toBe(0);
    });
  });

  test('Scenario: a video the account may not read is refused, and nothing is added', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny.shelfvideo" is no longer shared with the account', async () => {
      await goto(page, '#/library');
      google.deny('tiny.shelfvideo');
      await google.willPick('tiny.shelfvideo');
    });
    await test.step('When I pick it', async () => {
      await addFromDrive(page);
    });
    await test.step('Then the import says Google Drive gave no access, and nothing is added', async () => {
      await expect(page.getByTestId('import-status')).toHaveText("Couldn't add the video: no access to \"tiny.shelfvideo\" in Google Drive");
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
    });
  });

  test('Scenario: if the connection drops while adding, the import says so and nothing is left behind', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the connection to Google Drive drops while "medium.shelfvideo" downloads', async () => {
      await goto(page, '#/library');
      google.dropConnection('medium.shelfvideo');
      await google.willPick('medium.shelfvideo');
    });
    await test.step('When I pick it', async () => {
      await addFromDrive(page);
    });
    await test.step('Then the import says the connection was lost', async () => {
      await expect(page.getByTestId('import-status')).toHaveText("Couldn't add the video: the connection to Google Drive was lost");
    });
    await test.step('And nothing is left behind, even after a reload', async () => {
      await page.reload();
      await expect(page.getByTestId('screen-library')).toHaveAttribute('data-state', 'empty');
    });
  });

  test('Scenario: a video already in the library is refused before downloading', async ({ page, setUp, seedLibrary }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is already in the library', async () => {
      await goto(page, '#/library');
      await seedLibrary('tiny');
      await google.willPick('tiny.shelfvideo');
    });
    await test.step('When I pick "tiny.shelfvideo" again', async () => {
      await addFromDrive(page);
    });
    await test.step('Then it is refused as already in the library, after reading only the header at its start', async () => {
      await expect(page.getByTestId('import-status')).toHaveText("Couldn't add the video: \"tiny\" is already in the library");
      expect(google.bytesRead('tiny.shelfvideo')).toBeLessThanOrEqual(1024);
    });
  });

  test('Scenario: an hour later, adding from Google Drive asks to sign in again', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given I signed in and added "tiny"', async () => {
      await goto(page, '#/library');
      await google.willPick('tiny.shelfvideo');
      await addFromDrive(page);
      await expect(page.getByTestId('import-status')).toHaveText('Added "tiny".');
    });
    await test.step('When an hour passes and I add "medium.shelfvideo" from Google Drive', async () => {
      await page.clock.fastForward('01:00:00');
      await google.willPick('medium.shelfvideo');
      await addFromDrive(page);
    });
    await test.step('Then I am asked to sign in again, and it is added', async () => {
      await expect(page.getByTestId('import-status').filter({ hasText: 'medium' })).toHaveText('Added "medium".');
      expect(await google.signIns()).toBe(2);
    });
  });
});
