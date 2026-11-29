// A toast's Undo (or "Back to mine") undoes the change the toast is about,
// and only while that is still the latest change: after another edit the
// button goes, so it can never undo something else. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const kitJSON = (page) => page.evaluate(() => JSON.stringify(window.mimimaker.kit));
const toastButton = (page, label) => page.locator('#toasts .mm-toast button', { hasText: label });

async function deleteFirstPiece(page) {
  await page.click('[data-view=plan]');
  const piece = page.locator('.plan-item[data-index="0"]');
  await piece.waitFor();
  const box = await piece.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('.plan-item.sel[data-index="0"]').waitFor();
  await page.keyboard.press('Delete');
  await toastButton(page, 'Undo').waitFor();
}

test('the toast\'s Undo brings back the removed piece', async () => {
  const page = await F.openApp(browser, URL);
  const start = await page.evaluate(() => window.mimimaker.kit.items.length);
  await deleteFirstPiece(page);
  assert.equal(await page.evaluate(() => window.mimimaker.kit.items.length), start - 1);
  await toastButton(page, 'Undo').click();
  assert.equal(await page.evaluate(() => window.mimimaker.kit.items.length), start);
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});

test('after another edit, the toast\'s Undo is gone and nothing else is undone', async () => {
  const page = await F.openApp(browser, URL);
  await deleteFirstPiece(page);
  const button = toastButton(page, 'Undo');
  // another edit while the toast is up (typed, so it is still waiting to become an undo step)
  await page.evaluate(() => { window.mimimaker.kit.name = 'Edited after'; window.mimimaker.refresh(); });
  await page.waitForFunction(() => !document.querySelector('#toasts .mm-toast button'), null, { timeout: 2000 }).catch(() => {});
  const edited = await kitJSON(page);
  if (await button.count()) await button.click(); // if it is still there, it must do nothing
  assert.equal(await kitJSON(page), edited, 'the later edit stays, and the piece stays removed');
  assert.equal(await button.count(), 0, 'the button is withdrawn');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});

test('"Back to mine" after opening a link: gone once you edit the link\'s design', async () => {
  const src = (f) => pathToFileURL(path.join(__dirname, '../../src', f)).href;
  const { defaultKit } = await import(src('catalog.js'));
  const { shareHash } = await import(src('share.js'));
  const hash = await shareHash({ ...defaultKit(), name: 'From a link' });
  const page = await F.openApp(browser, URL);
  await page.evaluate(() => { window.mimimaker.kit.name = 'Mine'; window.mimimaker.refresh(); });
  await page.waitForTimeout(500); // saved, and an undo step
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(() => window.mimimaker.kit.name === 'From a link', null, { timeout: 8000 });
  const back = toastButton(page, 'Back to mine');
  await back.waitFor();
  await page.evaluate(() => { window.mimimaker.kit.name = 'From a link, edited'; window.mimimaker.refresh(); });
  await back.waitFor({ state: 'detached', timeout: 2000 }).catch(() => {}); // asserted just below
  assert.equal(await back.count(), 0, 'the button is withdrawn once the link\'s design is edited');
  assert.equal(await page.evaluate(() => window.mimimaker.kit.name), 'From a link, edited');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});
