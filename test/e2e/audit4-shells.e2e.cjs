// Switching on a book nook shell brings the room's furniture, windows and
// lights inside it; what can't fit is taken out with a toast that undoes it.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const OUTSIDE = /sticks out|outside the room|doesn't fit inside the wall|hangs off|off the (back|left|right) wall/;
const outside = (page) => page.evaluate((re) => window.mimimaker.compiled.warnings.map((w) => w.msg).filter((m) => new RegExp(re).test(m)), OUTSIDE.source);

test('book nook on: the room\'s contents come inside the shell, and undo puts them back', async () => {
  const page = await F.openApp(browser, URL);
  const start = await F.kit(page);
  await page.selectOption('select[data-shell=type]', 'nook');
  await page.waitForFunction(() => window.mimimaker.kit.shell?.type === 'nook');
  assert.deepEqual(await outside(page), [], 'nothing hangs outside the shell');
  const k = await F.kit(page);
  assert.ok(k.items.length >= 3, 'the furniture came along');
  assert.ok(k.openings.length >= 1, 'a window or door came along');
  await page.click('#btn-undo');
  await page.waitForFunction(() => !window.mimimaker.kit.shell);
  const back = await F.kit(page);
  assert.deepEqual(back.items, start.items, 'undo puts every piece back where it was');
  assert.deepEqual(back.openings, start.openings);
  F.assertClean(page);
  await page.context().close();
});

test('book nook on at 1:12: what can\'t fit is named in a toast whose Undo brings it back', async () => {
  const page = await F.openApp(browser, URL);
  await page.evaluate(() => { window.mimimaker.kit.scale = 12; window.mimimaker.refresh(); });
  const start = await F.kit(page);
  await page.selectOption('select[data-shell=type]', 'nook');
  await page.waitForFunction(() => window.mimimaker.kit.shell?.type === 'nook');
  const toast = page.locator('#toasts .mm-toast', { hasText: /doesn't fit|don't fit/ });
  await toast.waitFor();
  assert.match(await toast.innerText(), /book nook/i);
  assert.deepEqual(await outside(page), [], 'nothing hangs outside the shell');
  const k = await F.kit(page);
  assert.ok(k.items.length + k.openings.length < start.items.length + start.openings.length, 'something was taken out');
  await toast.locator('button', { hasText: 'Undo' }).click();
  await page.waitForFunction(() => !window.mimimaker.kit.shell);
  const back = await F.kit(page);
  assert.equal(back.items.length, start.items.length);
  assert.equal(back.openings.length, start.openings.length);
  F.assertClean(page);
  await page.context().close();
});
