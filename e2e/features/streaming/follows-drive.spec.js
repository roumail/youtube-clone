// Feature: Streamed videos follow Google Drive — the shelf is organised in
// Google Drive (or Finder), not in the app. A streamed video's title is its
// file name in Drive without ".shelfvideo", and its series is the folder it is
// in, directly under the shelf: "Kids Library/Show/…" is the series "Show",
// however deep it sits in "Show". The shelf is the top folder the account can
// see (the one shared with it; for an account that owns it, the first folder
// in My Drive). A video directly in the shelf is a video of its own, whatever
// its name: names don't make streamed series. In a series, "SxxEyy" in a name
// orders the episodes; the rest are listed A–Z after them, and a name starting
// with "<Series> - " is listed without it. Its tile counts "episodes" when all
// are numbered, else "videos" (series.spec.js). Stored videos have no folder and
// keep their own title and the name rule in series.spec.js.
// Renames and moves are picked up after each Google sign-in, in the same pass
// as videos gone from Drive (gone-from-drive.spec.js): nothing changes at
// start-up, so no tile moves from under a finger. When Drive can't answer for
// a video, it keeps its name and place.
// The same video is added once: a file already in the catalogue, or another
// file made from the same original (its header says which), is refused
// even under another name.
// Google is faked at the network boundary (fakeGoogle in e2e/support.js): the
// files listed in `folders` are in those folders under the shelf, the others
// directly in it. Not @ipad, for the same reason as add-from-drive.spec.js.
import {
  test, expect, goto, fixtureContainer, fakeGoogle, tapContinue, signInDue, downloadVideos, playerState,
} from '../../support.js';

const shared = () => ({
  'tiny.shelfvideo': fixtureContainer('tiny'),
  'medium.shelfvideo': fixtureContainer('medium'),
  'Show - S01E01 - First.shelfvideo': fixtureContainer('Show - S01E01 - First'),
  'Show - S01E02 - Second.shelfvideo': fixtureContainer('Show - S01E02 - Second'),
});

// Waits for this add's own row (rows are listed oldest first).
async function streamFromDrive(page, google, ...names) {
  const rows = page.getByTestId('import-status');
  const earlier = await rows.count();
  await google.willPick(...names);
  const signingIn = await signInDue(page);
  await page.getByTestId('add-from-drive-button').click();
  if (signingIn) await tapContinue(page);
  await expect(rows.nth(earlier)).toHaveAttribute('data-import', /done|error/);
  return rows.nth(earlier);
}

// Opens a video after its sign-in ran out (signing in, which picks up Drive's
// changes), then goes back to the library.
async function signInThroughVideo(page, title) {
  await item(page, title).tap();
  await expect(playerState(page)).toHaveAttribute('data-state', 'paused');
  await page.getByTestId('screen-player').getByTestId('back-button').click();
}

const item = (page, title) => page.getByTestId('library-item').filter({ hasText: title });
const series = (page, name) => page.getByTestId('series-item').filter({ hasText: name });

test.describe('Feature: Streamed videos follow Google Drive', () => {
  test('Scenario: a video renamed in Google Drive takes its new name at the next sign-in', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" and "medium" are streamed, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo', 'medium.shelfvideo');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When "tiny.shelfvideo" is renamed "Tiny Adventures.shelfvideo" in Google Drive', async () => {
      google.rename('tiny.shelfvideo', 'Tiny Adventures.shelfvideo');
    });
    await test.step('Then the library still says "tiny" until a sign-in', async () => {
      await expect(page.getByTestId('library-item')).toHaveText([/medium/, /tiny/]);
    });
    await test.step('When I open "medium" (signing in) and go back', async () => {
      await signInThroughVideo(page, 'medium');
    });
    await test.step('Then the library lists "medium" and "Tiny Adventures"', async () => {
      await expect(page.getByTestId('library-item')).toHaveText([/medium/, /Tiny Adventures/]);
    });
  });

  test('Scenario: a video moved into a folder joins that series at the next sign-in', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared(), { Show: ['Show - S01E01 - First.shelfvideo'] });
    await test.step('Given "Show" (1 episode) and "tiny" and "medium" are streamed, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'Show - S01E01 - First.shelfvideo', 'tiny.shelfvideo', 'medium.shelfvideo');
      await expect(series(page, 'Show')).toContainText('1 episode');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When "tiny" is moved into the folder "Show" in Google Drive, and I open "medium" (signing in)', async () => {
      google.move('tiny.shelfvideo', 'Show');
      await signInThroughVideo(page, 'medium');
    });
    await test.step('Then "Show" has 2 videos, and "tiny" is no longer a tile of its own', async () => {
      await expect(series(page, 'Show')).toContainText('2 videos');
      await expect(item(page, 'tiny')).toHaveCount(0);
    });
    await test.step('And in "Show", "tiny" is listed after the numbered episode', async () => {
      await series(page, 'Show').click();
      await expect(page.getByTestId('episode-item')).toHaveText([/S01E01.*First/, /tiny/]);
    });
  });

  test('Scenario: a video moved out of its folder, back into the shelf, is a video of its own again', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared(), { Show: ['Show - S01E01 - First.shelfvideo', 'tiny.shelfvideo'] });
    await test.step('Given "Show" with "First" and "tiny" is streamed, and "medium" too, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'Show - S01E01 - First.shelfvideo', 'tiny.shelfvideo', 'medium.shelfvideo');
      await expect(series(page, 'Show')).toContainText('2 videos');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When "tiny" is moved out of "Show", into the shelf, and I open "medium" (signing in)', async () => {
      google.move('tiny.shelfvideo', '');
      await signInThroughVideo(page, 'medium');
    });
    await test.step('Then "tiny" is a tile of its own, and "Show" has 1 episode', async () => {
      await expect(item(page, 'tiny')).toHaveCount(1);
      await expect(series(page, 'Show')).toContainText('1 episode');
    });
  });

  test('Scenario: videos directly in the shelf are videos of their own, whatever their names', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared());
    await test.step('When "Show - S01E01 - First" and "Show - S01E02 - Second", both directly in the shelf, are streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'Show - S01E01 - First.shelfvideo', 'Show - S01E02 - Second.shelfvideo');
    });
    await test.step('Then each is a tile of its own, and there is no series "Show"', async () => {
      await expect(page.getByTestId('library-item')).toHaveText([/Show - S01E01 - First/, /Show - S01E02 - Second/]);
      await expect(page.getByTestId('series-item')).toHaveCount(0);
    });
  });

  test('Scenario: in a series, a name starting with the series name is listed without it', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, {
      ...shared(),
      'Show - Bonus.shelfvideo': fixtureContainer('Show - Bonus'),
    }, { Show: ['Show - S01E02 - Second.shelfvideo', 'Show - Bonus.shelfvideo'] });
    await test.step('When "Show - S01E02 - Second" and "Show - Bonus", in the folder "Show", are streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'Show - S01E02 - Second.shelfvideo', 'Show - Bonus.shelfvideo');
    });
    await test.step('Then "Show" lists E02 "Second", then "Bonus"', async () => {
      await series(page, 'Show').click();
      await expect(page.getByTestId('episode-item')).toHaveText([/S01E02.*Second/, /^\s*Bonus\s*$/]);
    });
  });

  test('Scenario: another file of the same video is refused, even under another name', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, {
      ...shared(),
      'tiny (copy).shelfvideo': fixtureContainer('tiny'),
    });
    await test.step('Given "tiny" is streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo');
    });
    await test.step('When I add "tiny (copy)", made from the same original', async () => {
      const row = await streamFromDrive(page, google, 'tiny (copy).shelfvideo');
      await expect(row).toHaveText('Couldn\'t add the video: "tiny (copy)" is already in the library, as "tiny"');
    });
    await test.step('Then only "tiny" is listed', async () => {
      await expect(page.getByTestId('library-item')).toHaveText([/tiny/]);
    });
  });

  test('Scenario: a downloaded video takes its new name too, and stays downloaded', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" and "medium" are streamed and "medium" is downloaded, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo', 'medium.shelfvideo');
      await downloadVideos(page, 'medium');
      await expect(item(page, 'medium')).toHaveAttribute('data-downloaded', 'true');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When "medium.shelfvideo" is renamed "Medium Story.shelfvideo", and I open "tiny" (signing in)', async () => {
      google.rename('medium.shelfvideo', 'Medium Story.shelfvideo');
      await signInThroughVideo(page, 'tiny');
    });
    await test.step('Then the library lists "Medium Story", still downloaded', async () => {
      await expect(item(page, 'Medium Story')).toHaveAttribute('data-downloaded', 'true');
      await expect(page.getByTestId('library-item')).toHaveCount(2);
    });
  });

  test('Scenario: when Google Drive can\'t be reached for a video, it keeps its name and place', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared());
    await test.step('Given "tiny" and "medium" are streamed, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo', 'medium.shelfvideo');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When "tiny" is renamed in Google Drive but the connection drops for it, and I open "medium" (signing in)', async () => {
      google.rename('tiny.shelfvideo', 'Tiny Adventures.shelfvideo');
      google.dropConnection('Tiny Adventures.shelfvideo');
      await signInThroughVideo(page, 'medium');
    });
    await test.step('Then the library still lists "medium" and "tiny"', async () => {
      await expect(page.getByTestId('library-item')).toHaveText([/medium/, /tiny/]);
    });
  });

  test('Scenario: for an account that owns the shelf, the shelf is its folder in My Drive', async ({ page, setUp }) => {
    const google = await fakeGoogle(page, shared(), { Show: ['Show - S01E01 - First.shelfvideo'] }, { ownsShelf: true });
    await test.step('When "tiny", directly in the shelf, and "First", in its folder "Show", are streamed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo', 'Show - S01E01 - First.shelfvideo');
    });
    await test.step('Then "tiny" is a video of its own and "Show" is a series; there is no series "Kids Library"', async () => {
      await expect(item(page, 'tiny')).toHaveCount(1);
      await expect(series(page, 'Show')).toContainText('1 episode');
      await expect(series(page, 'Kids Library')).toHaveCount(0);
    });
  });

  test('Scenario: when Google Drive can\'t be reached for a video\'s folder, the video keeps its name and place', async ({ page, setUp }) => {
    await page.clock.install();
    const google = await fakeGoogle(page, shared(), { Show: ['tiny.shelfvideo'] });
    await test.step('Given "tiny", in the folder "Show", and "medium" are streamed, and an hour has passed', async () => {
      await goto(page, '#/library');
      await streamFromDrive(page, google, 'tiny.shelfvideo', 'medium.shelfvideo');
      await expect(series(page, 'Show')).toContainText('1 video');
      await page.clock.fastForward('01:00:00');
    });
    await test.step('When "tiny" is renamed in Google Drive but the connection drops for "Show", and I open "medium" (signing in)', async () => {
      google.rename('tiny.shelfvideo', 'Tiny Adventures.shelfvideo');
      google.dropConnection('Show');
      await signInThroughVideo(page, 'medium');
    });
    await test.step('Then "Show" still has "tiny"', async () => {
      await series(page, 'Show').click();
      await expect(page.getByTestId('episode-item')).toHaveText([/tiny/]);
    });
  });
});
