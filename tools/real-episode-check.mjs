// Manual check (not CI): add and play a REAL prepared episode in the real app,
// using the locally installed Google Chrome in a visible window (so it runs on
// the real display, e.g. a P3 MacBook screen) — the same flow as on the iPad.
//
//   node tools/real-episode-check.mjs "<Kids Library>/The Sleepy Teapot.shelfvideo" [app-url]   (.kidsvideo works too)
//
// app-url: the live site by default. Before a release, the version about to be
// released, served locally: python3 -m http.server 8765 --bind 127.0.0.1 --directory app
// and http://localhost:8765/ as app-url.
//
// Uses a fresh throwaway browser profile, with a simulated Touch ID in it (a
// virtual authenticator, so no finger is needed). Nothing is uploaded: files
// go from disk straight into that profile's storage.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const folder = process.argv[2];
const DEFAULT_URL = 'https://kids.rohailtaimour.com/';
const url = process.argv[3] ?? DEFAULT_URL;
if (!folder || !fs.existsSync(folder)) {
  console.error('usage: node tools/real-episode-check.mjs <file.shelfvideo> [app-url]');
  process.exit(2);
}
const files = [folder];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'episode-check-'));
// localhost (Face ID needs a name, not an IP) is served on 127.0.0.1 (see AGENTS.md, Releases).
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chrome', headless: false, viewport: null, args: ['--host-resolver-rules=MAP localhost 127.0.0.1'],
});
const page = context.pages()[0] ?? await context.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
// A file that doesn't load is reported by its URL (below), not by the console.
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`console: ${m.text()}`);
});
// Served locally, the files only the deploy writes are missing, as they should be.
const deployOnly = /\/(google|version)\.json(\?|$)/;
page.on('response', (r) => {
  if (r.status() >= 400 && !(url !== DEFAULT_URL && deployOnly.test(r.url()))) problems.push(`${r.status()}: ${r.url()}`);
});

const cdp = await context.newCDPSession(page);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
  protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
  hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
} });

const id = (t) => page.getByTestId(t);
const step = (msg) => console.log(`• ${msg}`);

let ok = false;
try {
  await page.goto(url);
  await page.waitForSelector('[data-testid="app"][data-ready="true"]');
  step(`app loaded: ${url}`);

  await id('setup-faceid-button').click(); // first run
  await page.waitForSelector('[data-testid="unlock-prompt"]', { state: 'hidden' });
  step('Face ID set up');

  const chooser = page.waitForEvent('filechooser');
  await id('add-video-button').click(); // Face ID, then "Continue" opens the picker
  await id('unlock-continue-button').click();
  await (await chooser).setFiles(files);
  const started = Date.now();
  await page.waitForFunction(() => ['done', 'error'].includes(
    document.querySelector('[data-testid="import-status"]').dataset.import), null, { timeout: 15 * 60_000 });
  const importState = await id('import-status').getAttribute('data-import');
  step(`import ${importState} after ${((Date.now() - started) / 1000).toFixed(1)} s: ${await id('import-status').textContent()}`);
  if (importState !== 'done') throw new Error('import failed');

  await id('library-item').first().click();
  await page.waitForSelector('[data-testid="screen-player"][data-state="paused"]', { timeout: 60_000 });
  await id('play-button').click(); // Face ID
  // With the watch-time limit on and no time set yet, Play first asks how long.
  const playing = page.locator('[data-testid="screen-player"][data-state="playing"]');
  await playing.or(id('budget-prompt')).first().waitFor({ timeout: 60_000 });
  if (await id('budget-prompt').isVisible()) {
    await id('budget-option-20').click();
    step('watch time set: 20 min');
  }
  await playing.waitFor({ timeout: 60_000 });
  const t0 = await id('player-video').evaluate((v) => v.currentTime);
  await page.waitForFunction((t) => document.querySelector('[data-testid="player-video"]').currentTime > t + 1, t0, { timeout: 30_000 });
  step('playing (time advances)');
  await id('pause-button').click();
  await page.waitForSelector('[data-testid="screen-player"][data-state="paused"]');
  step('paused without Face ID');
  ok = problems.length === 0;
} catch (e) {
  console.error(`FAILED: ${e.message}`);
} finally {
  const shot = path.join(os.tmpdir(), 'real-episode-check.png'); // never inside the library
  await page.screenshot({ path: shot }).catch(() => {});
  console.log(`screenshot: ${shot}`);
  if (problems.length) console.log(`problems:\n  ${problems.join('\n  ')}`);
  await context.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(ok ? 'RESULT: OK' : 'RESULT: FAILED');
process.exit(ok ? 0 : 1);
