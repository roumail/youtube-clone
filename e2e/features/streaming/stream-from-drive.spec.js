// Feature: Streamed videos — a video added from Google Drive streams: this
// device keeps only its title and poster in its catalogue and plays the video
// from the shelf (the Kids Library in Google Drive) while the child watches.
// Streaming needs the internet. A stored video (added with "Add video", from
// Files / AirDrop) is a copy on the device and plays offline. The catalogue
// shows which is which.
// Google's sign-in lasts about an hour and renewing it needs a tap (Safari only
// opens Google's window from one). It is renewed on the tap that opens a
// streamed video, so play then starts straight after Face ID; it is kept
// while the app stays open (a reload keeps it) until it runs out. Closing the
// app ends it, and so does "Sign out of Google" in settings, which also tells
// Google to end it (still forgotten on the device when Google can't be
// reached). Settings says until when the sign-in lasts (the device's time
// format), or "Not signed in to Google" when there is none. A sign-in kept by an earlier version (localStorage
// 'kids-google-sign-in-readonly') is forgotten. When play itself needs a new
// sign-in (it ran out), Face ID is followed by a tap on "Continue", which
// opens Google's window (unlock.spec.js). Once the device account has
// approved the app, renewing asks nothing: Google's window opens and closes.
// In a playlist, the next streamed video is got ready while the one before
// it plays: its start and its first seconds are read from Google Drive then,
// kept in memory only (never stored on the device), so it plays at once when
// its turn comes.
// Playing a selection whose first video streams, with a sign-in due: Play opens
// Google's window, and the videos stay ticked until the sign-in is done; only
// then does the player open. If the window is closed, they stay ticked and the
// library says so. The selection is kept in this browsing session only while
// the sign-in is open, so a reload during it doesn't lose the ticks; any other
// reload does (playlist.spec.js).
// Google is faked at the network boundary (fakeGoogle in e2e/support.js).
// Not @ipad, for the same reason as add-from-shelf.spec.js.
import { statSync } from 'node:fs';
import {
  test, expect, goto, openVideo, startPlaying, expectPlaying, fixtureContainer, fixtureBeforeRename,
  fixtureParts, fakeGoogle, freeSpace, containerSize, playerState, tapContinue, selectVideos,
  streamFromShelf,
} from '../../support.js';

const shared = () => ({
  'tiny.shelfvideo': fixtureContainer('tiny'),
  'medium.shelfvideo': fixtureContainer('medium'),
});

// Bytes a streamed add may read: header, the manifest and the poster,
// never the audio or video.
const headerAndPoster = (name) => {
  const [, , , poster] = fixtureParts(name);
  return 64 * 1024 + statSync(poster).size;
};

// Waits for this add's own row (rows are listed oldest first).
async function streamFromDrive(page, google, ...names) {
  const rows = page.getByTestId('import-status');
  const earlier = await rows.count();
  await streamFromShelf(page, ...names);
  await expect(rows.nth(earlier)).toHaveAttribute('data-import', /done|error/);
}

// Play when the sign-in has run out: Face ID, then "Continue" signs in, then it plays.
async function playSigningIn(page) {
  await page.getByTestId('play-button').tap();
  await tapContinue(page);
  await expectPlaying(page);
}

// Reload the app, and wait until Google is loaded again.
async function reopen(page) {
  await page.reload();
  await expect(page.getByTestId('add-from-drive-button')).toBeVisible();
}

// Close the app and open it again: what it keeps only while open (this
// browsing session's storage) is gone; the library and settings stay.
async function closeAndOpen(page) {
  await page.evaluate(() => sessionStorage.clear());
  await reopen(page);
}

// Open settings from the library; Face ID passes.
async function openSettings(page) {
  await page.getByTestId('settings-button').click();
  await expect(page.getByTestId('screen-settings')).toHaveAttribute('data-state', 'unlocked');
}

// "medium" then "tiny" are streamed and ticked in that order, with a sign-in due.
async function tickWithSignInDue(page, google) {
  await goto(page, '#/library');
  await streamFromDrive(page, google, 'medium.shelfvideo', 'tiny.shelfvideo');
  await closeAndOpen(page);
  await selectVideos(page, 'medium', 'tiny');
}

async function expectBothTicked(page) {
  await expect(page.getByTestId('screen-library')).toBeVisible();
  await expect(page.getByTestId('selection-count')).toHaveText('2 selected');
  for (const [title, place] of [['medium', '1'], ['tiny', '2']]) {
    await expect(page.getByTestId('library-item').filter({ hasText: title }).getByTestId('selection-number')).toHaveText(place);
  }
}

// "medium" (one minute long) plays, then "tiny" by itself.
async function expectBothPlay(page) {
  await startPlaying(page);
  await expect(page.getByTestId('time-total')).toHaveText('01:00');
  const medium = page.url();
  await page.getByTestId('seek-bar').fill('58');
  await expect.poll(() => page.url()).not.toBe(medium);
  await expectPlaying(page);
}

test.describe('Feature: Streamed videos', () => {
  test('Scenario: a streamed video is listed with title and poster, marked as streamed, after reading only its start', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given the catalogue is empty', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I stream "tiny.shelfvideo" from Google Drive', async () => {
      await streamFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('Then "tiny" is listed with its poster and marked as streamed', async () => {
      await expect(page.getByTestId('import-status')).toHaveText('Added 1 of 1 videos from "Kids Library".');
      const item = page.getByTestId('library-item').filter({ hasText: 'tiny' });
      await expect(item).toHaveAttribute('data-plays-from', 'drive');
      await expect(item.locator('img')).toBeVisible();
    });
    await test.step('And none of its audio or video was downloaded', async () => {
      expect(google.bytesRead('tiny.shelfvideo')).toBeLessThanOrEqual(headerAndPoster('tiny'));
    });
  });

  test('Scenario: a stored video is marked as stored', async ({ page, setUp, seedLibrary }) => {
    await test.step('Given "tiny" is stored on this device', async () => {
      await goto(page, '#/library');
      await seedLibrary('tiny');
    });
    await test.step('Then it is marked as playing from this device', async () => {
      await expect(page.getByTestId('library-item').filter({ hasText: 'tiny' })).toHaveAttribute('data-plays-from', 'device');
    });
  });

  test('Scenario: a streamed video plays after Face ID, reading from Google Drive as it plays', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
    });
    const before = google.bytesRead('tiny.shelfvideo');
    await test.step('When I open it and play with Face ID', async () => {
      await openVideo(page, 'tiny');
      await startPlaying(page);
    });
    await test.step('Then it plays, and its video is read from Google Drive', async () => {
      await expect.poll(() => google.bytesRead('tiny.shelfvideo')).toBeGreaterThan(before);
    });
  });

  test('Scenario: in a playlist, the next streamed video is read while the one before plays, and plays by itself when its turn comes; nothing of it is stored', async ({ page, setUp, faceId }) => {
    const google = await fakeGoogle(page, shared());
    const tile = (title) => page.getByTestId('library-item').filter({ hasText: title });
    await test.step('Given "medium" and "tiny" are streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'medium.shelfvideo', 'tiny.shelfvideo');
    });
    const added = google.bytesRead('tiny.shelfvideo');
    await test.step('When I tick "medium" then "tiny", tap Play and pass Face ID', async () => {
      await selectVideos(page, 'medium', 'tiny');
      await page.getByTestId('selection-play').tap();
      await startPlaying(page);
    });
    await test.step('Then, while "medium" plays, "tiny" is read from Google Drive', async () => {
      await expect.poll(() => google.bytesRead('tiny.shelfvideo')).toBeGreaterThan(added);
      await expectPlaying(page);
      await expect(page.getByTestId('time-total')).toHaveText('01:00');
    });
    const uses = await faceId.uses();
    await test.step('When "medium" ends', async () => {
      await page.getByTestId('seek-bar').fill('58');
    });
    await test.step('Then "tiny" plays by itself, with no Face ID asked', async () => {
      const id = await tile('tiny').getAttribute('data-video-id');
      await expect.poll(() => decodeURIComponent(page.url()).endsWith(`#/player/${id}`)).toBe(true);
      await expectPlaying(page);
      await expect(page.getByTestId('unlock-prompt')).toBeHidden();
      expect(await faceId.uses()).toBe(uses);
    });
    await test.step('And nothing of "tiny" is stored: it is not downloaded, and no cache holds anything from Google', async () => {
      const fromGoogle = await page.evaluate(async () => {
        const urls = [];
        for (const name of await caches.keys()) {
          for (const r of await (await caches.open(name)).keys()) urls.push(r.url);
        }
        return urls.filter((u) => !u.startsWith(location.origin));
      });
      expect(fromGoogle).toEqual([]);
      await page.getByTestId('screen-player').getByTestId('back-button').click();
      await expect(tile('tiny')).toHaveAttribute('data-downloaded', 'false');
    });
  });

  test('Scenario: a .kidsvideo prepared before the rename to shelfvideo streams and plays', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, { 'Before Rename.kidsvideo': fixtureBeforeRename() });
    await test.step('Given the catalogue is empty', async () => {
      await goto(page, '#/library');
    });
    await test.step('When I stream "Before Rename.kidsvideo" from Google Drive', async () => {
      await streamFromDrive(page, google, 'Before Rename.kidsvideo');
    });
    await test.step('Then it is added under its file name, and plays after Face ID', async () => {
      await expect(page.getByTestId('import-status')).toHaveText('Added 1 of 1 videos from "Kids Library".');
      await openVideo(page, 'Before Rename');
      await startPlaying(page);
    });
  });

  test('Scenario: seeking in a streamed video plays from the new position', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "medium" is streamed and playing', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'medium.shelfvideo');
      await openVideo(page, 'medium');
      await startPlaying(page);
    });
    await test.step('When I seek to the middle', async () => {
      const box = await page.getByTestId('seek-bar').boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    });
    await test.step('Then it plays on from there', async () => {
      await expectPlaying(page);
      expect(await page.getByTestId('player-video').evaluate((v) => v.currentTime)).toBeGreaterThan(1);
    });
  });

  test('Scenario: opening a streamed video after the sign-in has run out signs in again on that tap; it plays after Face ID as usual', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When I open it', async () => {
      await openVideo(page, 'tiny');
    });
    await test.step('Then Google\'s sign-in was shown again on that tap', async () => {
      expect(await google.signIns()).toBe(2);
    });
    await test.step('And it plays after Face ID, without signing in again', async () => {
      await startPlaying(page);
      expect(await google.signIns()).toBe(2);
    });
  });

  test('Scenario: reloading the app within the hour does not ask to sign in again', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, and the app was reloaded since', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await reopen(page);
    });
    await test.step('When I open it and play with Face ID', async () => {
      await openVideo(page, 'tiny');
      await startPlaying(page);
    });
    await test.step('Then it plays, and Google\'s sign-in was not shown', async () => {
      expect(await google.signIns()).toBe(0);
    });
  });

  test('Scenario: a streamed video reached without a tap (the browser\'s back or forward) after the sign-in ran out signs in when played', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    let address;
    await test.step('Given "tiny" is streamed and was opened once, and an hour has passed back on the library', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await openVideo(page, 'tiny');
      address = await page.evaluate(() => location.hash);
      await page.getByTestId('screen-player').getByTestId('back-button').tap();
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When the browser goes forward to it again', async () => {
      await page.evaluate((hash) => { location.hash = hash; }, address);
    });
    await test.step('Then it opens paused, and play (Face ID, then "Continue") signs in, then plays', async () => {
      await expect(playerState(page)).toHaveAttribute('data-state', 'paused');
      await playSigningIn(page);
      expect(await google.signIns()).toBe(2);
    });
  });

  test('Scenario: reached without a tap after the sign-in ran out, a video no longer shared says so when played', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    let address;
    await test.step('Given "tiny" is streamed and was opened once, and an hour has passed back on the library', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await openVideo(page, 'tiny');
      address = await page.evaluate(() => location.hash);
      await page.getByTestId('screen-player').getByTestId('back-button').tap();
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When it is no longer shared, and the browser goes forward to it and I play (Face ID, then "Continue")', async () => {
      google.deny('tiny.shelfvideo');
      await page.evaluate((hash) => { location.hash = hash; }, address);
      await expect(playerState(page)).toHaveAttribute('data-state', 'paused');
      await page.getByTestId('play-button').tap();
      await tapContinue(page);
    });
    await test.step('Then, after signing in, it says there is no access to it in Google Drive', async () => {
      await expect(playerState(page)).toHaveAttribute('data-state', 'error');
      await expect(page.getByTestId('player-error')).toHaveText('no access to "tiny.shelfvideo" in Google Drive');
    });
  });

  test('Scenario: when the Google sign-in runs out during a video, it pauses; play signs in again and goes on from there', async ({ page, setUp }) => {
    // Google's sign-in in the browser lasts about an hour, and renewing it needs
    // a tap. So the video pauses just before it runs out, and play renews it:
    // Face ID (needed for every resume anyway), then a tap on "Continue".
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    let pausedAt;
    await test.step('Given "medium" is streamed and playing', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'medium.shelfvideo');
      await openVideo(page, 'medium');
      await startPlaying(page);
    });
    await test.step('When the sign-in is about to run out', async () => {
      await page.clock.fastForward('59:00');
    });
    await test.step('Then it pauses', async () => {
      await expect(playerState(page)).toHaveAttribute('data-state', 'paused');
      pausedAt = await page.getByTestId('player-video').evaluate((v) => v.currentTime);
    });
    await test.step('And play (Face ID, then "Continue") shows Google\'s sign-in again, and it plays on from where it paused', async () => {
      await playSigningIn(page);
      expect(await google.signIns()).toBe(2);
      expect(await page.getByTestId('player-video').evaluate((v) => v.currentTime)).toBeGreaterThanOrEqual(pausedAt);
    });
  });

  test('Scenario: with no connection to Google Drive, a streamed video says it needs the internet; a stored one still plays', async ({ page, setUp, seedLibrary }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is stored and "medium" is streamed', async () => {
      await goto(page, '#/library');
      await seedLibrary('tiny');
      await streamFromDrive(page, google, 'medium.shelfvideo');
    });
    await test.step('When the connection to Google Drive is gone and I open "medium"', async () => {
      google.dropConnection('medium.shelfvideo');
      await page.getByTestId('library-item').filter({ hasText: 'medium' }).tap();
    });
    await test.step('Then it says it needs the internet, with no play button', async () => {
      await expect(playerState(page)).toHaveAttribute('data-state', 'error');
      await expect(page.getByTestId('player-error')).toHaveText('"medium" streams from Google Drive and needs the internet.');
      await expect(page.getByTestId('play-button')).toBeHidden();
    });
    await test.step('And "tiny" still plays', async () => {
      await page.getByTestId('screen-player').getByTestId('back-button').tap();
      await openVideo(page, 'tiny');
      await startPlaying(page);
    });
  });

  test('Scenario: a streamed video the account can no longer read says so when opened', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When it is no longer shared with the account, and I open it', async () => {
      google.deny('tiny.shelfvideo');
      await page.getByTestId('library-item').filter({ hasText: 'tiny' }).tap();
    });
    await test.step('Then, after signing in, it says there is no access to it in Google Drive', async () => {
      await expect(playerState(page)).toHaveAttribute('data-state', 'error');
      await expect(page.getByTestId('player-error')).toHaveText('no access to "tiny.shelfvideo" in Google Drive');
      expect(await google.signIns()).toBe(2);
    });
  });

  test('Scenario: closing Google\'s sign-in when opening a streamed video says so', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When I open it and close Google\'s sign-in', async () => {
      await google.signInWillBeCancelled();
      await page.getByTestId('library-item').filter({ hasText: 'tiny' }).tap();
    });
    await test.step('Then it does not open, and says the sign-in was closed', async () => {
      await expect(playerState(page)).toHaveAttribute('data-state', 'error');
      await expect(page.getByTestId('player-error')).toHaveText('the Google sign-in was closed');
    });
  });

  test('Scenario: closing Google\'s sign-in when playing leaves the video unplayed and says so', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "medium" is streamed and paused because the sign-in ran out', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'medium.shelfvideo');
      await openVideo(page, 'medium');
      await startPlaying(page);
      await page.clock.fastForward('59:00');
      await expect(playerState(page)).toHaveAttribute('data-state', 'paused');
    });
    await test.step('When I play (Face ID, then "Continue") and close Google\'s sign-in', async () => {
      await google.signInWillBeCancelled();
      await page.getByTestId('play-button').tap();
      await tapContinue(page);
    });
    await test.step('Then it does not play, and says the sign-in was closed', async () => {
      await expect(playerState(page)).toHaveAttribute('data-state', 'error');
      await expect(page.getByTestId('player-error')).toHaveText('the Google sign-in was closed');
    });
  });

  test.fixme('Scenario: playing a selection with a sign-in due keeps it ticked while Google\'s sign-in is open, then plays it in the order ticked', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "medium" then "tiny" are ticked, and a sign-in is due', async () => {
      await tickWithSignInDue(page, google);
    });
    await test.step('When I tap Play and Google\'s sign-in is open', async () => {
      await google.signInWillStayOpen();
      await page.getByTestId('selection-play').tap();
      expect(await google.signIns()).toBe(1);
    });
    await test.step('Then the library still shows both ticked', async () => {
      await expectBothTicked(page);
    });
    await test.step('And once I have signed in, "medium" plays after Face ID, then "tiny"', async () => {
      await google.finishSignIn();
      await expectBothPlay(page);
      expect(await google.signIns()).toBe(1);
    });
  });

  test.fixme('Scenario: closing Google\'s sign-in when playing a selection keeps it ticked and says so; Play asks again', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "medium" then "tiny" are ticked, and a sign-in is due', async () => {
      await tickWithSignInDue(page, google);
    });
    await test.step('When I tap Play and close Google\'s sign-in', async () => {
      await google.signInWillBeCancelled();
      await page.getByTestId('selection-play').tap();
    });
    await test.step('Then the library says so, with both still ticked', async () => {
      await expect(page.getByTestId('import-status')).toHaveText(['Couldn\'t play the selection: the Google sign-in was closed. Tap Play to try again.']);
      await expectBothTicked(page);
    });
    await test.step('And when I tap Play again and sign in, they play', async () => {
      await google.signInWillBeAccepted();
      await page.getByTestId('selection-play').tap();
      await expectBothPlay(page);
    });
  });

  test.fixme('Scenario: a reload while Google\'s sign-in is open keeps the selection; a later reload does not', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "medium" then "tiny" are ticked, and Play has opened Google\'s sign-in', async () => {
      await tickWithSignInDue(page, google);
      await google.signInWillStayOpen();
      await page.getByTestId('selection-play').tap();
    });
    await test.step('When the app reloads', async () => {
      await reopen(page);
    });
    await test.step('Then both are still ticked, in the same order', async () => {
      await expectBothTicked(page);
    });
    await test.step('And when the app reloads again, with no sign-in open, nothing is ticked', async () => {
      await reopen(page);
      await expect(page.getByTestId('library-item')).toHaveCount(2);
      await expect(page.getByTestId('selection-bar')).toBeHidden();
    });
  });

  test.fixme('Scenario: cancelling the selection while Google\'s sign-in is open plays nothing', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "medium" then "tiny" are ticked, and Play has opened Google\'s sign-in', async () => {
      await tickWithSignInDue(page, google);
      await google.signInWillStayOpen();
      await page.getByTestId('selection-play').tap();
    });
    await test.step('When I cancel the selection, then finish signing in', async () => {
      await page.getByTestId('selection-cancel').tap();
      await google.finishSignIn();
      await expect.poll(() => page.evaluate(() => sessionStorage.getItem('kids-google-sign-in-readonly'))).not.toBeNull();
    });
    await test.step('Then I am still in the library, with nothing ticked', async () => {
      await openSettings(page);
      await expect(page.getByTestId('google-status')).toHaveText(/^Signed in to Google until /);
      await page.getByTestId('screen-settings').getByTestId('back-button').click();
      await expect(page.getByTestId('screen-library')).toBeVisible();
      await expect(page.getByTestId('selection-bar')).toBeHidden();
    });
  });

  test('Scenario: closing the app and opening it again asks to sign in again on the tap that opens a streamed video', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, and the app was closed and opened again within the hour', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await closeAndOpen(page);
    });
    await test.step('When I open it', async () => {
      await openVideo(page, 'tiny');
    });
    await test.step('Then Google\'s sign-in was shown on that tap', async () => {
      expect(await google.signIns()).toBe(1);
    });
  });

  test('Scenario: a Google sign-in kept by an earlier version is forgotten', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, and an earlier version kept a sign-in that has not run out', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await page.evaluate(() => localStorage.setItem('kids-google-sign-in-readonly',
        JSON.stringify({ value: 'fake-token', expiresAt: Date.now() + 30 * 60 * 1000 })));
    });
    await test.step('When the app is closed and opened again, and I open "tiny"', async () => {
      await closeAndOpen(page);
      await openVideo(page, 'tiny');
    });
    await test.step('Then Google\'s sign-in was shown on that tap, and the earlier sign-in is gone', async () => {
      expect(await google.signIns()).toBe(1);
      expect(await page.evaluate(() => localStorage.getItem('kids-google-sign-in-readonly'))).toBeNull();
    });
  });

  test('Scenario: "Sign out of Google" in settings ends the sign-in; the next streamed video asks again', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given settings shows no "Sign out of Google" before any sign-in', async () => {
      await goto(page, '#/library');
      await openSettings(page);
      await expect(page.getByTestId('sign-out-google-button')).toBeHidden();
    });
    await test.step('And "tiny" is streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('When I open settings (Face ID passes) and tap "Sign out of Google"', async () => {
      await openSettings(page);
      await page.getByTestId('sign-out-google-button').click();
    });
    await test.step('Then Google was told to end the sign-in, and the button is gone', async () => {
      await expect.poll(() => google.signOuts()).toBe(1);
      await expect(page.getByTestId('sign-out-google-button')).toBeHidden();
    });
    await test.step('And opening "tiny" shows Google\'s sign-in again on that tap', async () => {
      await goto(page, '#/library');
      await openVideo(page, 'tiny');
      expect(await google.signIns()).toBe(2);
    });
  });

  test('Scenario: settings says until when the Google sign-in lasts, or that there is none', async ({ page, setUp }) => {
    await page.clock.install({ time: new Date('2026-12-01T10:00:00') });
    const google = await fakeGoogle(page, shared());
    await test.step('Given no Google sign-in yet, settings says so', async () => {
      await goto(page, '#/library');
      await openSettings(page);
      await expect(page.getByTestId('google-status')).toHaveText('Not signed in to Google');
    });
    await test.step('When I sign in at 10:00 by streaming "tiny", and open settings', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await openSettings(page);
    });
    await test.step('Then it says the sign-in lasts until 10:58 (a minute before Google\'s ends)', async () => {
      await expect(page.getByTestId('google-status')).toHaveText(/^Signed in to Google until 10:58/);
    });
    await test.step('And after "Sign out of Google", it says there is none', async () => {
      await page.getByTestId('sign-out-google-button').click();
      await expect(page.getByTestId('google-status')).toHaveText('Not signed in to Google');
    });
  });

  test('Scenario: "Sign out of Google" without a connection still forgets the sign-in on this device', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, settings is open, and the connection is lost', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await openSettings(page);
      await page.context().setOffline(true);
    });
    await test.step('When I tap "Sign out of Google"', async () => {
      await page.getByTestId('sign-out-google-button').click();
    });
    await test.step('Then the button is gone, and after a reload with the connection back, opening "tiny" asks to sign in', async () => {
      await expect(page.getByTestId('sign-out-google-button')).toBeHidden();
      await page.context().setOffline(false);
      await goto(page, '#/library');
      await reopen(page);
      await openVideo(page, 'tiny');
      expect(await google.signIns()).toBe(1);
    });
  });

  test.fixme('Scenario: a streamed video plays with no Google sign-in at all (parked)', async ({ page, setUp }) => {
    // Parked 2026-11-20, to revisit: sharing the shelf's files as "anyone with
    // the link" would let them stream with the API key alone, no sign-in. Ruled
    // out for now: the videos would be viewable by anyone who gets a link.
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed, and the app was reopened since', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await reopen(page);
    });
    await test.step('When a day has passed and I open it and play with Face ID', async () => {
      await page.clock.fastForward('24:00:00');
      await openVideo(page, 'tiny');
      await startPlaying(page);
    });
    await test.step('Then Google\'s sign-in was never shown again', async () => {
      expect(await google.signIns()).toBe(0);
    });
  });

  test('Scenario: streamed videos stay in the catalogue after a reload', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('When I reload the app', async () => {
      await page.reload();
    });
    await test.step('Then "tiny" is still listed as streamed', async () => {
      await expect(page.getByTestId('library-item').filter({ hasText: 'tiny' })).toHaveAttribute('data-plays-from', 'drive');
    });
  });

  test('Scenario: removing a streamed video hides it from this device; it stays in Google Drive', async ({ page, setUp }) => {
    // Nothing of a streamed video is stored, so removing it only changes what
    // this device shows; a stored video's copy is deleted (remove-video.spec.js).
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" and "medium" are streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo', 'medium.shelfvideo');
    });
    await test.step('When I tick "tiny", tap "Remove 1" and pass Face ID', async () => {
      await selectVideos(page, 'tiny');
      await page.getByTestId('selection-remove').tap();
    });
    await test.step('Then only "medium" is listed, and Google Drive was only ever read', async () => {
      await expect(page.getByTestId('library-item')).toHaveCount(1);
      await expect(page.getByTestId('library-item').filter({ hasText: 'medium' })).toBeVisible();
      expect(google.requestsOtherThanReads()).toBe(0);
    });
  });

  test('Scenario: a removed streamed video can be added again from Google Drive', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" was streamed and then removed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
      await selectVideos(page, 'tiny');
      await page.getByTestId('selection-remove').tap();
      await expect(page.getByTestId('library-item')).toHaveCount(0);
    });
    await test.step('When I add "tiny.shelfvideo" from Google Drive again', async () => {
      await streamFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('Then it is listed again', async () => {
      await expect(page.getByTestId('library-item').filter({ hasText: 'tiny' })).toHaveAttribute('data-plays-from', 'drive');
    });
  });

  test('Scenario: a title already in the catalogue is refused, stored or streamed', async ({ page, setUp, seedLibrary }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" is stored', async () => {
      await goto(page, '#/library');
      await seedLibrary('tiny');
    });
    await test.step('When I tap "Add from Google Drive"', async () => {
      await page.getByTestId('add-from-drive-button').click();
      await tapContinue(page);
    });
    await test.step('Then "tiny" is listed as already in the library and can\'t be ticked, and the library lists it once', async () => {
      const tiny = page.getByTestId('drive-choose-item').filter({ hasText: 'tiny' });
      await expect(tiny).toHaveAttribute('data-state', 'in-library');
      await expect(tiny.getByTestId('drive-choose-box')).toBeDisabled();
      await page.getByTestId('drive-choose-cancel').click();
      await expect(page.getByTestId('library-item')).toHaveCount(1);
    });
  });

  test('Scenario: streaming needs no free space for the video itself', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('Given there is room for only half of "tiny"', async () => {
      await freeSpace(page, Math.floor(containerSize('tiny') / 2));
      await goto(page, '#/library');
    });
    await test.step('When I stream "tiny.shelfvideo" from Google Drive', async () => {
      await streamFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('Then it is added', async () => {
      await expect(page.getByTestId('import-status')).toHaveText('Added 1 of 1 videos from "Kids Library".');
    });
  });
});
