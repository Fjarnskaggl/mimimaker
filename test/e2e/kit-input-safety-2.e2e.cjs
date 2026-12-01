// A share link or an opened file is written by whoever sent it (#1, second
// round): markup in its lighting must not run in the plan, and a file that
// isn't a kit gets a plain message.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser, hash;
const IMG = '<img src=x onerror=top.__pwned=1>';

before(async () => {
  server = await startServer(); URL = server.url; browser = await chromium.launch();
  const src = (f) => pathToFileURL(path.join(__dirname, '../../src', f)).href;
  const { defaultKit } = await import(src('catalog.js'));
  const { shareHash } = await import(src('share.js'));
  const kit = defaultKit();
  kit.name = 'Hostile lights';
  kit.scale = `24${IMG}`;
  kit.room = { ...kit.room, width: 'abc' };
  kit.lighting = { ...kit.lighting, enabled: true, power: { ...kit.lighting.power, wall: IMG }, leds: [{ mount: IMG, wall: 'back', pos: 50, elev: 100 }] };
  hash = await shareHash(kit);
});
after(async () => { await browser?.close(); server?.close(); });

test('a share link with markup in its lighting and numbers runs nothing, and the plan still draws', async () => {
  const page = await F.openApp(browser, URL + hash);
  await page.waitForFunction(() => window.mimimaker.kit.name === 'Hostile lights', null, { timeout: 8000 });
  const kit = await F.kit(page);
  assert.equal(kit.lighting.power.wall, 'back');
  assert.equal(kit.lighting.leds[0].mount, 'wall');
  assert.equal(kit.scale, 12, 'a broken scale falls back to the default 1:12');
  assert.ok(Number.isFinite(kit.room.width));
  await page.click('[data-view=plan]');
  await page.locator('.plan-canvas svg, #view svg').first().waitFor();
  assert.equal(await page.locator('.plan-led').count(), 1, 'the light is on the plan');
  assert.equal(await page.evaluate(() => document.querySelectorAll('img[src="x"]').length), 0);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  await page.context().close();
});

test('opening a file whose JSON is not a kit says so plainly', async () => {
  const page = await F.openApp(browser, URL);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mimi-')), 'null.json');
  fs.writeFileSync(file, 'null');
  await page.setInputFiles('#file-open', file);
  const toast = page.locator('.mm-toast').filter({ hasText: 'mimimaker kit' });
  await toast.first().waitFor({ timeout: 5000 });
  assert.match(await toast.first().innerText(), /That file isn't a mimimaker kit\./);
  assert.doesNotMatch(await toast.first().innerText(), /Cannot read properties/);
  await page.context().close();
});
