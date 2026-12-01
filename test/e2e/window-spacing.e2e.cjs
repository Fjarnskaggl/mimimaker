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
    // an empty back wall: nothing hanging on it for a window to avoid
    k.items = k.items.filter((it) => it.wall !== 'back' || it.x != null);
    k.lighting.leds = k.lighting.leds.filter((l) => l.mount !== 'wall' || l.wall !== 'back');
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

test('a window the even spacing would hang over a picture goes on clear wall instead', async () => {
  const page = await F.openApp(browser, URL);
  // a 3 m back wall with the arch at a quarter and a picture at three quarters, where even spacing would put a window
  await page.evaluate(() => {
    const k = window.mimimaker.kit;
    k.room.width = 300;
    k.openings.find((o) => o.wall === 'back').pos = 75;
    Object.assign(k.items.find((it) => it.type === 'frame'), { wall: 'back', pos: 225 });
    k.lighting.leds = k.lighting.leds.filter((l) => l.mount !== 'wall' || l.wall !== 'back');
    window.mimimaker.refresh();
  });
  await page.click('#rail-window');
  await page.click('#rail-window');
  await page.locator('.mm-toast', { hasText: /Added a window to the (back|left|right) wall/ }).first().waitFor({ timeout: 5000 });
  const clash = await page.evaluate(async () => {
    const { wallSpan } = await import('/src/plan.js');
    const k = window.mimimaker.kit;
    const meet = (a, b) => a.wall === b.wall && a.u0 < b.u1 && b.u0 < a.u1 && a.v0 < b.v1 && b.v0 < a.v1;
    const span = (o) => ({ wall: o.wall, u0: o.pos - o.width / 2, u1: o.pos + o.width / 2, v0: o.sill, v1: o.sill + o.height });
    return k.openings.some((o) => k.items.map(wallSpan).some((s) => s && meet(span(o), s)));
  });
  assert.equal(clash, false, 'no window hangs over a wall piece');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});
