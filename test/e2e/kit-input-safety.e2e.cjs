// A share link is written by whoever sent it. Opening one whose values hold
// markup must not run anything, in the app or in the printable guide.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser, hash;
const PAYLOAD = '"/><img src=x onerror=top.__pwned=1><x a="';

before(async () => {
  server = await startServer(); URL = server.url; browser = await chromium.launch();
  const src = (f) => pathToFileURL(path.join(__dirname, '../../src', f)).href;
  const { defaultKit, CATALOG } = await import(src('catalog.js'));
  const { shareHash } = await import(src('share.js'));
  const kit = defaultKit();
  kit.name = 'Hostile link';
  kit.materials = kit.materials.map((m) => ({ ...m, color: PAYLOAD, thickness: `2${PAYLOAD}`, sheet: [`279${PAYLOAD}`, 279] }));
  kit.openings = [...kit.openings, { kind: 'window', wall: '<img src=x onerror=top.__pwned=1>', pos: 20, elev: 30, width: 30, height: 30 }];
  const wallType = Object.keys(CATALOG).find((t) => CATALOG[t].placement === 'wall');
  kit.items = [...kit.items,
    { type: wallType, params: { ...CATALOG[wallType].defaults }, material: 'card110', wall: '<img src=x onerror=top.__pwned=1>', pos: 10, elev: 40 },
    { type: 'toString', params: {}, material: 'card110', x: 10, y: 10, rot: 0 }];
  hash = await shareHash(kit);
});
after(async () => { await browser?.close(); server?.close(); });

const injectedImgs = (page) => page.evaluate(() => document.querySelectorAll('img[src="x"]').length);

test('a share link carrying markup in its colours, walls and piece types runs nothing, anywhere', async () => {
  const page = await F.openApp(browser, URL + hash);
  await page.waitForFunction(() => window.mimimaker.kit.name === 'Hostile link', null, { timeout: 8000 });

  // the values were cleaned on the way in
  const kit = await F.kit(page);
  assert.ok(kit.materials.every((m) => /^#[0-9a-f]{3,8}$/i.test(m.color)), 'colours are hex colours');
  assert.ok(kit.materials.every((m) => Number.isFinite(m.thickness) && m.sheet.every(Number.isFinite)), 'sizes are numbers');
  assert.ok(kit.openings.every((o) => ['back', 'left', 'right'].includes(o.wall)), 'openings are on real walls');
  assert.ok(kit.items.every((i) => i.wall == null || ['back', 'left', 'right'].includes(i.wall)), 'wall pieces are on real walls');
  assert.ok(!kit.items.some((i) => i.type === 'toString'), 'no inherited name as a piece');

  // every screen that draws kit values
  await page.click('[data-view=plan]');
  await page.locator('.plan-canvas svg, #view svg').first().waitFor();
  assert.equal(await injectedImgs(page), 0, 'plan');
  await page.click('[data-step=make]');
  await page.locator('.sheet-svg').first().waitFor();
  assert.equal(await injectedImgs(page), 0, 'make');
  await page.click('[data-step=build]');
  await page.locator('.t4-mode').waitFor();
  if (!(await page.locator('.guide-frame').isVisible())) await page.click('.t4-mode [data-mode=guide]');
  const guide = page.frameLocator('.guide-frame');
  await guide.locator('svg').first().waitFor();
  assert.equal(await guide.locator('img[src="x"]').count(), 0, 'guide');
  assert.match(await guide.locator('body').innerText(), /Hostile link/, 'the guide still shows the kit');

  assert.equal(await page.evaluate(() => window.__pwned), undefined, 'no injected handler ran');
  assert.deepEqual(page.problems().filter((p) => !/favicon/.test(p)), []);
});

test('the printable guide is sandboxed: no script can run in it, and it still prints', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-step=build]');
  await page.locator('.t4-mode').waitFor();
  const sandbox = await page.locator('.guide-frame').getAttribute('sandbox');
  assert.notEqual(sandbox, null, 'the guide iframe has a sandbox');
  const tokens = sandbox.split(/\s+/);
  assert.ok(!tokens.includes('allow-scripts'), 'scripts stay off in the guide');
  assert.ok(tokens.includes('allow-modals'), 'the print dialog can still open');
  assert.ok(tokens.includes('allow-same-origin'), 'the app can still call print() on it');
  // the Print guide button reaches the guide's print()
  if (!(await page.locator('.guide-frame').isVisible())) await page.click('.t4-mode [data-mode=guide]');
  await page.frameLocator('.guide-frame').locator('svg').first().waitFor();
  const printed = await page.evaluate(() => {
    const w = document.querySelector('.guide-frame').contentWindow;
    let called = false;
    w.print = () => { called = true; };
    [...document.querySelectorAll('.guide-tools button')].find((b) => /Print guide/.test(b.textContent))?.click();
    return called;
  });
  assert.equal(printed, true);
});
