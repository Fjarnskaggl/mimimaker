// Audit 5: wall pieces from the drawer used to land on the back wall's
// centre every time, on the reading nook's window and on each other, with
// "All good" showing and a toast pointing at the floor plan. Run with:
// npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

test('wall pieces from the drawer hang on clear wall; a piece over the window says so', async () => {
  const page = await F.openApp(browser, URL);
  const before = (await F.kit(page)).items.length;
  await page.click('#rail-pieces');
  for (const [type, label] of [['frame', 'Picture frame'], ['tv', 'Wall TV'], ['wallshelf', 'Open wall shelf']]) {
    await page.fill('#drawer input', label);
    await page.click(`.piece[data-piece="${type}"]`);
  }
  await page.locator('.mm-toast', { hasText: 'Added open wall shelf. Drag its handles to move it.' }).first().waitFor({ timeout: 5000 });
  await page.click('#drawer [data-action=close]');

  const spans = await page.evaluate(async () => {
    const { wallSpan } = await import('/src/plan.js');
    return window.mimimaker.kit.items.map(wallSpan);
  });
  const kit = await F.kit(page);
  const meet = (a, b) => a.wall === b.wall && a.u0 < b.u1 && b.u0 < a.u1 && a.v0 < b.v1 && b.v0 < a.v1;
  const added = spans.slice(before);
  assert.equal(added.length, 3);
  for (const [k, s] of added.entries()) {
    for (const o of kit.openings) assert.ok(!meet(s, { wall: o.wall, u0: o.pos - o.width / 2, u1: o.pos + o.width / 2, v0: o.sill, v1: o.sill + o.height }), `piece ${k} is off the ${o.kind}`);
    spans.forEach((t, j) => { if (t && j !== before + k) assert.ok(!meet(s, t), `piece ${k} is off wall piece ${j}`); });
  }

  // move the selected shelf onto the window by its position fields: the inspector says it hangs over it
  const win = kit.openings.find((o) => o.wall === 'back');
  assert.match(await F.inspectorTitle(page), /wall shelf/i, 'the last piece added is selected');
  await page.locator('#sidebar summary', { hasText: 'Position' }).click();
  const field = (label) => page.locator('#sidebar label.field', { hasText: label }).locator('input');
  await page.locator('#sidebar label.field', { hasText: 'Wall' }).locator('select').selectOption('back');
  await field('Along wall').fill(String(win.pos)); await field('Along wall').press('Enter');
  await field('Centre height').fill(String(win.sill + win.height / 2)); await field('Centre height').press('Enter');
  await page.locator('#sidebar', { hasText: 'Hangs over a window.' }).waitFor({ timeout: 5000 });
  F.assertClean(page);
});

test('the overlap notice comes and goes as a floor piece is moved by its position fields', async () => {
  const page = await F.openApp(browser, URL);
  const kit = await F.kit(page);
  const chair = kit.items.findIndex((it) => it.type === 'armchair');
  const shelf = kit.items.find((it) => it.type === 'bookshelf');
  await page.click('[data-view=plan]');
  await page.locator(`.plan-item[data-index="${chair}"]`).click();
  await page.locator('#sidebar summary', { hasText: 'Position' }).click();
  const field = (label) => page.locator('#sidebar label.field', { hasText: label }).locator('input');
  await field('From left').fill(String(shelf.x)); await field('From left').press('Enter');
  await field('From back').fill(String(shelf.y)); await field('From back').press('Enter');
  await page.locator('#sidebar', { hasText: 'Overlaps another piece.' }).waitFor({ timeout: 5000 });
  await field('From left').fill(String(kit.items[chair].x)); await field('From left').press('Enter');
  await field('From back').fill(String(kit.items[chair].y)); await field('From back').press('Enter');
  await page.waitForFunction(() => !/Overlaps another piece/.test(document.querySelector('#sidebar').textContent), null, { timeout: 5000 });
  F.assertClean(page);
});
