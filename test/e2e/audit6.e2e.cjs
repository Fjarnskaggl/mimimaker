// Audit 6 in the browser: the builder's Save tab, the Checks pill and the
// Make header. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

test("the builder's Save tab says what to check in words", async () => {
  const page = await F.openApp(browser, URL);
  await page.click('#rail-pieces');
  await page.locator('#drawer .chip', { hasText: 'My pieces' }).click();
  await page.click('#drawer [data-action=make-piece]');
  for (const k of ['w', 'd', 'h']) await page.fill(`#builder [data-size=${k}] input`, '3');
  await page.click('#builder-tab-save');
  const warn = page.locator('.builder-checks [data-state=warn]').first();
  assert.match(await warn.innerText(), /mm/, 'a 3 cm block in thick board has something to say');
  assert.doesNotMatch(await page.innerText('.builder-checks'), /\[object/);
  await page.close();
});

test('two pieces in one spot: the Checks pill says so, and clears when one goes', async () => {
  const page = await F.openApp(browser, URL);
  assert.match(await page.innerText('#checks'), /All good/);
  await page.evaluate(() => { const k = window.mimimaker.kit; k.items.push(structuredClone(k.items.find((i) => i.type === 'armchair'))); window.mimimaker.refresh(); });
  assert.match(await page.innerText('#checks'), /1 to check/);
  await page.click('#checks');
  assert.match(await page.innerText('#warnings'), /overlap/);
  await page.evaluate(() => { window.mimimaker.kit.items.pop(); window.mimimaker.refresh(); });
  assert.match(await page.innerText('#checks'), /All good/);
  await page.close();
});

test('Make on a laptop: the three download buttons share a row', async () => {
  const page = await F.openApp(browser, URL, { viewport: { width: 1280, height: 800 } });
  await page.click('.mm-steps [data-step=make]');
  const tops = [];
  for (const id of ['#btn-handcut', '#btn-printcut', '#btn-zip']) tops.push((await page.locator(id).boundingBox()).y);
  assert.ok(Math.max(...tops) - Math.min(...tops) < 2, `tops ${tops}`);
  await page.close();
});

test('a browser with no room to save says so', async () => {
  const page = await F.openApp(browser, URL);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.click('#rail-window');
  await page.locator('#toasts', { hasText: 'Export project' }).waitFor({ timeout: 3000 });
  await page.close();
});
