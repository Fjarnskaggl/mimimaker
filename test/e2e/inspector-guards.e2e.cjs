// Three guards on editing: plan shortcuts stay off behind an open dialog,
// number fields keep their limits, and a texture change doesn't leave the
// inspector editing an old copy of the kit. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const items = (page) => page.evaluate(() => JSON.stringify(window.mimimaker.kit.items));

test('plan shortcuts do nothing to the room behind an open dialog', async () => {
  const page = await F.openApp(browser, URL);
  assert.ok(JSON.parse(await items(page)).length > 0, 'the default kit has pieces');
  await page.click('[data-view=plan]');
  const piece = page.locator('.plan-item[data-index="0"]');
  await piece.waitFor();
  const box = await piece.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('.plan-item.sel[data-index="0"]').waitFor();
  const before = await items(page);

  await page.evaluate(() => { for (const id of ['btn-share', 'btn-bundle']) document.getElementById(id).hidden = false; }); // sharing is on hold: hidden in the UI
  await page.click('#btn-file');
  await page.click('#btn-bundle');
  const dlg = page.locator('#bundle');
  await dlg.waitFor({ state: 'visible' });
  await dlg.locator('button').first().focus();
  for (const key of ['Delete', 'Backspace', 'r', 'd', 'ArrowRight', 'Shift+ArrowDown']) await page.keyboard.press(key);
  assert.equal(await items(page), before, 'no piece deleted, turned, copied or moved');

  await page.keyboard.press('Escape'); // closes the dialog
  await dlg.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.plan-item.sel[data-index="0"]').count(), 1, 'Escape in the dialog kept the selection');
  // the shortcuts work again once it is closed
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await items(page), before, 'arrow nudges the piece with the dialog closed');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});

test('room size fields keep their minimum: a too-small value is not applied while typing, and is raised on leaving the field', async () => {
  const page = await F.openApp(browser, URL);
  const width = page.locator('#sidebar details.section', { hasText: 'Room box' }).locator('label.field', { hasText: 'Width' }).locator('input');
  await width.waitFor();
  const start = await page.evaluate(() => window.mimimaker.kit.room.width);
  const min = Number(await width.getAttribute('min')); // an 8 cm wide finished box at the kit's scale
  assert.ok(min > 20 && min < start, `minimum ${min} cm`);

  await width.fill('5');
  assert.equal(await page.evaluate(() => window.mimimaker.kit.room.width), start, 'a 5 cm room is not built while you type');
  await width.press('Tab');
  assert.equal(await page.evaluate(() => window.mimimaker.kit.room.width), min, 'raised to the minimum');
  assert.equal(await width.inputValue(), String(min), 'the field shows what was applied');

  await width.fill('-5');
  await width.press('Tab');
  assert.equal(await page.evaluate(() => window.mimimaker.kit.room.width), min);

  await width.fill('250');
  assert.equal(await page.evaluate(() => window.mimimaker.kit.room.width), 250, 'an in-range value applies as you type');

  await width.fill('');
  await width.press('Tab');
  assert.equal(await page.evaluate(() => window.mimimaker.kit.room.width), 250, 'an empty field keeps the last value');
  assert.equal(await width.inputValue(), '250');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});

test('a texture change, then a book nook shape: the shape sticks', async () => {
  const page = await F.openApp(browser, URL, { webgl: true });
  await page.waitForSelector('#sidebar #texture-picker', { state: 'visible' });
  const floorMat = await page.evaluate(() => window.mimimaker.kit.room.floor.material);
  await page.locator(`#texture-picker select[data-material="${floorMat}"]`).selectOption('tiles');
  await page.waitForFunction((m) => window.mimimaker.kit.look?.textures?.[m]?.id === 'tiles', floorMat);

  await page.selectOption('select[data-shell=type]', 'nook');
  await page.waitForFunction(() => window.mimimaker.kit.shell?.type === 'nook', null, { timeout: 5000 });
  assert.equal(await page.evaluate((m) => window.mimimaker.kit.look.textures[m].id, floorMat), 'tiles', 'the texture is kept too');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});
