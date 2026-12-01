// User journey: size the room box like a real kit, and see that it always
// has a top. Pick a standard size, watch the finished size and the room
// change, undo it, resize by hand within the limits, then check the ceiling in
// the plan and the cut parts, and open the room up to a gable roof.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const STAGE = '.stage';
const roomSection = (page) => page.locator('details.section', { has: page.locator('summary', { hasText: 'Room box' }) });
const partNames = (page) => page.evaluate(() => window.mimimaker.compiled.parts.filter((p) => p.group === 'Room box').map((p) => p.name));

test('flow: pick a standard kit size, undo it, and resize within the limits', async () => {
  const page = await F.openApp(browser, URL);
  const room = roomSection(page);
  const size = room.locator('select[data-room-size]');
  const finished = room.locator('[data-room-finished]');
  assert.equal(await size.inputValue(), 'standard', 'a new kit is a standard kit size');
  assert.match(await finished.innerText(), /Finished box: 21 × 18\.5 × 18 cm/);
  assert.match(await finished.innerText(), /Rolife/);

  const before = await F.kit(page);
  await F.expectRedraw(page, STAGE, () => size.selectOption('compact'), 'picking the compact size');
  const after = await F.kit(page);
  assert.ok(after.room.width < before.room.width, 'the room got narrower');
  assert.equal(after.items.length, before.items.length, 'everything came along');
  assert.match(await roomSection(page).locator('[data-room-finished]').innerText(), /Finished box: 16 × 16 × 15 cm/);

  // undo brings the size back
  await page.locator(STAGE).click({ position: { x: 10, y: 10 } });
  await page.keyboard.press('Control+z');
  await page.waitForFunction((w) => window.mimimaker.kit.room.width === w, before.room.width);
  assert.equal(await roomSection(page).locator('select[data-room-size]').inputValue(), 'standard');

  // typing a width makes it a custom size, held to the limits
  const width = roomSection(page).locator('label.field', { hasText: 'Width' }).locator('input');
  const max = Number(await width.getAttribute('max'));
  assert.ok(max > before.room.width && max < 1000, `the width stops at ${max} cm`);
  await width.fill('5000');
  await width.press('Enter');
  await page.waitForFunction((m) => window.mimimaker.kit.room.width === m, max);
  assert.equal(await roomSection(page).locator('select[data-room-size]').inputValue(), '', 'a custom size');
  assert.match(await roomSection(page).locator('[data-room-finished]').innerText(), /Finished box: 30 ×/, 'at most 30 cm wide');
  F.assertClean(page, 'sizing the room');
  await page.context().close();
});

test('flow: the room always has a top, in the plan and in the cut parts, unless it opens up to a roof', async () => {
  const page = await F.openApp(browser, URL);
  assert.ok((await partNames(page)).includes('Ceiling'), 'the ceiling is cut');
  assert.equal(await roomSection(page).locator('label.check', { hasText: /^Ceiling$/ }).count(), 0, 'there is no switch to take the top off');

  await page.click('.seg button:has-text("Plan"), button:has-text("Plan")');
  await page.locator('.plan-svg [data-top=ceiling]').waitFor({ timeout: 5000 });

  // a gable roof can be the top instead of a flat ceiling
  await roomSection(page).locator('input[data-room-roof=gable]').check();
  const flat = roomSection(page).locator('input[data-room-roof=ceiling]');
  assert.equal(await flat.isChecked(), true, 'still a flat ceiling under the roof');
  await flat.uncheck();
  await page.locator('.plan-svg [data-top=roof]').waitFor({ timeout: 5000 });
  assert.ok(!(await partNames(page)).includes('Ceiling'), 'open up to the roof');
  // taking the roof off brings the ceiling back
  await roomSection(page).locator('input[data-room-roof=gable]').uncheck();
  await page.locator('.plan-svg [data-top=ceiling]').waitFor({ timeout: 5000 });
  assert.ok((await partNames(page)).includes('Ceiling'));

  // the ceiling is on the cutting sheets too
  await page.click('[data-step=make]');
  await page.locator('.sheet-card').first().waitFor({ state: 'visible', timeout: 5000 });
  const onSheets = await page.evaluate(() => window.mimimaker.compiled.sheets.some((s) => s.placements.some((pl) => pl.part.name === 'Ceiling')));
  assert.ok(onSheets, 'the ceiling is laid out to cut');
  F.assertClean(page, 'the room top');
  await page.context().close();
});

test('flow: picking 1:12 in Make keeps the standard box, so every part still cuts; undo brings 1:24 back', async () => {
  const page = await F.openApp(browser, URL);
  const before = await F.kit(page);
  await page.click('[data-step=make]');
  const scale = page.locator('label.field', { hasText: 'Scale' }).locator('select');
  await scale.selectOption('12');
  await page.waitForFunction(() => window.mimimaker.kit.scale === 12);
  await page.locator('.mm-toast', { hasText: /Kept the standard room box at 1:12/ }).first().waitFor({ timeout: 5000 });
  const errors = await page.evaluate(() => window.mimimaker.compiled.warnings.filter((w) => w.level === 'error').map((w) => w.msg));
  assert.deepEqual(errors, [], 'every part fits its sheet');
  const after = await F.kit(page);
  assert.ok(after.room.width < before.room.width, 'the room is smaller in real cm, the box the same');
  await page.locator('.page.make h2').first().click();
  await page.keyboard.press('Control+z');
  await page.waitForFunction((w) => window.mimimaker.kit.scale === 24 && window.mimimaker.kit.room.width === w, before.room.width);
  F.assertClean(page, 'changing the scale');
  await page.context().close();
});
