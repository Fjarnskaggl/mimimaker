// A kit holds at most MAX_OPENINGS openings (#1, third round): adding one
// more from the rail says so instead of growing the kit.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser, hash;

before(async () => {
  server = await startServer(); URL = server.url; browser = await chromium.launch();
  const src = (f) => pathToFileURL(path.join(__dirname, '../../src', f)).href;
  const { defaultKit } = await import(src('catalog.js'));
  const { shareHash } = await import(src('share.js'));
  const kit = defaultKit();
  kit.name = 'Full of windows';
  kit.openings = Array.from({ length: 200 }, (_, i) => ({ wall: ['back', 'left', 'right'][i % 3], kind: 'window', pos: 5 + (i % 30) * 3, sill: 5 + Math.floor(i / 30) * 10, width: 5, height: 5, trim: false }));
  hash = await shareHash(kit);
});
after(async () => { await browser?.close(); server?.close(); });

test('adding a window to a kit that already holds 200 openings says so and adds nothing', async () => {
  const page = await F.openApp(browser, URL + hash);
  await page.waitForFunction(() => window.mimimaker.kit.name === 'Full of windows', null, { timeout: 15000 });
  assert.equal((await F.kit(page)).openings.length, 200);
  await page.click('#rail-window');
  await page.locator('#toasts', { hasText: 'A kit holds up to 200 openings.' }).waitFor({ timeout: 5000 });
  assert.equal((await F.kit(page)).openings.length, 200);
  await page.context().close();
});
