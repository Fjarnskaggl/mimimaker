// Third audit (#1): undo, redo and a reload clean the kit, and the cleaner
// keeps at most 500 pieces and 200 lights. The app must never make more, so
// adding or duplicating past that is refused with a plain message, and every
// piece survives undo, redo and a reload. The shelf-gap fields have a maximum.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const PIECES = 'A kit holds up to 500 pieces. Remove one to add another.';
const LIGHTS = 'A kit holds up to 200 lights. Remove one to add another.';
const count = (page) => page.evaluate(() => ({ items: window.mimimaker.kit.items.length, leds: window.mimimaker.kit.lighting.leds.length }));
const toastSays = (page, msg) => page.locator('.mm-toast').filter({ hasText: msg }).first().waitFor({ timeout: 5000 });

test('the 501st piece and a duplicate at 500 are refused with a message; undo, redo and reload keep every piece', async () => {
  const page = await F.openApp(browser, URL);
  // 499 tables (one shape, so cheap to compile), recorded as one step
  await page.evaluate(() => {
    const k = window.mimimaker.kit;
    k.scale = 24; // tables at 1:24 are three parts each, so 500 of them stay quick to compile
    k.items = Array.from({ length: 499 }, (_, i) => ({ type: 'table', params: {}, material: 'card110', x: 10 + (i % 20) * 4, y: 10 + Math.floor(i / 20) * 2, rot: 0 }));
    window.mimimaker.refresh();
  });
  assert.equal((await count(page)).items, 499);

  await page.click('#rail-pieces');
  await page.click('.piece[data-piece="table"]');
  await page.waitForFunction(() => window.mimimaker.kit.items.length === 500);
  await page.click('.piece[data-piece="table"]');
  await toastSays(page, PIECES);
  assert.equal((await count(page)).items, 500, 'the 501st piece is not added');
  await page.click('#drawer [data-action=close]');

  // the new table is selected: Duplicate in the inspector is refused too
  assert.match(await F.inspectorTitle(page), /table/i);
  await page.locator('.mm-toast').evaluateAll((els) => els.forEach((e) => e.remove()));
  await page.locator('#sidebar button', { hasText: 'Duplicate' }).click();
  await toastSays(page, PIECES);
  assert.equal((await count(page)).items, 500, 'no copy past the cap');
  // and so is the D shortcut
  await page.click('[data-view=plan]');
  await page.locator('.mm-toast').evaluateAll((els) => els.forEach((e) => e.remove()));
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('d');
  await toastSays(page, PIECES);
  assert.equal((await count(page)).items, 500);

  // undo takes the last table away, redo brings it back, a reload keeps all 500
  await page.click('#btn-undo');
  await page.waitForFunction(() => window.mimimaker.kit.items.length === 499);
  await page.click('#btn-redo');
  await page.waitForFunction(() => window.mimimaker.kit.items.length === 500);
  await page.reload();
  await F.ready(page);
  assert.equal((await count(page)).items, 500, 'a reload keeps every piece');
  F.assertClean(page, 'at the piece cap');
  await page.context().close();
});

test('the 201st light is refused with a message, and a reload keeps all 200', async () => {
  const page = await F.openApp(browser, URL);
  await page.evaluate(() => {
    const L = window.mimimaker.kit.lighting;
    L.enabled = true;
    L.leds = Array.from({ length: 199 }, (_, i) => ({ name: '', mount: 'ceiling', color: 'warm', x: 10 + (i % 20) * 4, y: 10 + Math.floor(i / 20) * 4 }));
    window.mimimaker.refresh();
  });
  await page.click('[data-step=light]');
  const add = async () => {
    const back = page.locator('#sidebar [data-action=back]');
    if (await back.count()) await back.click();
    await page.evaluate(() => { for (const d of document.querySelectorAll('#sidebar details.section')) d.open = true; });
    await page.locator('#sidebar .add-row button', { hasText: /^Ceiling$/ }).click();
  };
  await add();
  await page.waitForFunction(() => window.mimimaker.kit.lighting.leds.length === 200);
  await add();
  await toastSays(page, LIGHTS);
  assert.equal((await count(page)).leds, 200, 'the 201st light is not added');
  await page.click('#btn-undo');
  await page.waitForFunction(() => window.mimimaker.kit.lighting.leds.length === 199);
  await page.click('#btn-redo');
  await page.waitForFunction(() => window.mimimaker.kit.lighting.leds.length === 200);
  await page.reload();
  await F.ready(page);
  assert.equal((await count(page)).leds, 200, 'a reload keeps every light');
  F.assertClean(page, 'at the light cap');
  await page.context().close();
});

test('the shelf-gap fields stop at the largest gap a shell takes', async () => {
  const page = await F.openApp(browser, URL);
  await page.evaluate(() => { window.mimimaker.kit.scale = 87; window.mimimaker.refresh(); });
  await page.selectOption('select[data-shell=type]', 'nook');
  for (const k of ['w', 'h', 'd']) {
    const input = page.locator(`input[data-shell-gap=${k}]`);
    assert.equal(await input.getAttribute('max'), '2000', `gap ${k} has a maximum`);
    assert.equal(await input.getAttribute('min'), '20');
  }
  // a gap 600 mm wide at 1:87 makes a room over 50 m wide, and no check calls it wrong
  const w = page.locator('input[data-shell-gap=w]');
  await w.fill('600');
  await w.press('Enter');
  await page.waitForFunction(() => window.mimimaker.kit.shell.gap.w === 600);
  assert.ok((await F.kit(page)).room.width > 5000);
  const problems = await page.evaluate(async () => (await import('./src/kit.js')).kitInputProblems(window.mimimaker.kit));
  assert.deepEqual(problems, []);
  F.assertClean(page, 'a wide nook');
  await page.context().close();
});
