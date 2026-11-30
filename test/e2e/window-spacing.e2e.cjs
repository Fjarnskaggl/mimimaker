// Adding windows from the rail spaces them evenly along the back wall, so a
// second window doesn't land on top of the first. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

test('two windows added to an empty back wall sit at a third and two thirds of it, three at quarters', async () => {
  const page = await F.openApp(browser, URL);
  await page.evaluate(() => {
    const k = window.mimimaker.kit;
    k.openings = k.openings.filter((o) => o.wall !== 'back');
    k.room.width = 300;
    window.mimimaker.refresh();
  });
  const back = () => page.evaluate(() => window.mimimaker.kit.openings.filter((o) => o.wall === 'back').map((o) => o.pos).sort((a, b) => a - b));
  await page.click('#rail-window');
  await page.waitForFunction(() => window.mimimaker.kit.openings.filter((o) => o.wall === 'back').length === 1);
  assert.deepEqual(await back(), [150]);
  await page.click('#rail-window');
  await page.waitForFunction(() => window.mimimaker.kit.openings.filter((o) => o.wall === 'back').length === 2);
  assert.deepEqual(await back(), [100, 200]);
  await page.click('#rail-window');
  await page.waitForFunction(() => window.mimimaker.kit.openings.filter((o) => o.wall === 'back').length === 3);
  assert.deepEqual(await back(), [75, 150, 225]);
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});
