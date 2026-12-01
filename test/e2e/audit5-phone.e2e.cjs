// Audit 5 on a phone: the step bar cut "Build" off the right edge, the 3D
// view's hint ran out of the stage and talked about a mouse and keys, and two
// fingers on the 3D view could not zoom it (there was no way to zoom at all).
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const STAGE = '.stage';
for (const [name, device] of [['Pixel 7', devices['Pixel 7']], ['a 360 px phone', { ...devices['Galaxy S9+'], viewport: { width: 360, height: 740 } }]]) {
  test(`phone (${name}): all four steps show in full in the step bar`, async () => {
    const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
    const page = await F.openApp(browser, URL, { context });
    const nav = await page.locator('.steps-nav').boundingBox();
    for (const step of ['design', 'light', 'make', 'build']) {
      const b = await page.locator(`.mm-steps [data-step=${step}]`).boundingBox();
      assert.ok(b.x >= nav.x - 0.5 && b.x + b.width <= nav.x + nav.width + 0.5, `${step} sits inside the step bar (${b.x}+${b.width} vs ${nav.x}+${nav.width})`);
      const clipped = await page.locator(`.mm-steps [data-step=${step}] .label`).evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      assert.ok(!clipped, `${step}'s name isn't cut off`);
    }
    await context.close();
  });
}

test('phone: the 3D hint fits in the stage and talks about fingers, not a mouse or keys', async () => {
  const context = await browser.newContext({ ...devices['Pixel 7'], reducedMotion: 'reduce' });
  const page = await F.openApp(browser, URL, { context });
  const hint = page.locator('[data-stage-hint]');
  const text = await hint.innerText();
  assert.match(text, /pinch to zoom/i);
  assert.match(text, /tap a piece/i);
  assert.doesNotMatch(text, /scroll to zoom|Alt|Del remove|click/i);
  const hb = await hint.boundingBox(), sb = await page.locator('.stage-wrap').boundingBox();
  assert.ok(hb.x + hb.width <= sb.x + sb.width + 0.5, `the hint ends inside the stage (${hb.x + hb.width} > ${sb.x + sb.width})`);
  assert.ok(await hint.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'the hint is not cut off');
  await context.close();
});

for (const webgl of [false, true]) {
  test(`phone: two fingers pinch the 3D view to zoom it (${webgl ? 'Realistic 3D' : 'sketch'})`, async () => {
    const context = await browser.newContext({ ...devices['Pixel 7'], reducedMotion: 'reduce' });
    const page = await F.openApp(browser, URL, { context, webgl });
    if (webgl) await F.settled(page, STAGE, { timeout: 15000 });
    const box = await page.locator(STAGE).boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const fingers = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] });
    const yaw0 = await page.locator('.orbit input').first().inputValue();
    await F.expectRedraw(page, STAGE, async () => {
      await fingers('touchStart', 30);
      for (let i = 1; i <= 10; i++) await fingers('touchMove', 30 + i * 8);
      await fingers('touchEnd');
    }, 'pinching the 3D view open');
    const zoom = await page.evaluate(() => document.querySelector('.stage').dataset.zoom);
    assert.ok(Number(zoom) > 1.5, `the view zoomed in (zoom ${zoom})`);
    assert.equal(await page.locator('.orbit input').first().inputValue(), yaw0, 'a pinch does not turn the room');
    F.assertClean(page);
    await context.close();
  });
}

test('desktop: the open piece drawer sits beside the 3D view, so the view switch and a new piece stay in sight', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('#rail-pieces');
  const drawer = await page.locator('#drawer').boundingBox();
  const stage = await page.locator('.stage-wrap').boundingBox();
  assert.ok(drawer.x + drawer.width <= stage.x + 0.5, `the drawer ends (${drawer.x + drawer.width}) before the view starts (${stage.x})`);
  await page.click('[data-view=plan]', { timeout: 3000 }); // not covered by the drawer
  await page.locator('.plan-canvas').waitFor();
  await page.click('[data-view="3d"]', { timeout: 3000 });
  await page.click('#drawer [data-action=close]');
  const wide = await page.locator('.stage-wrap').boundingBox();
  assert.ok(wide.width > stage.width + 100, 'closing the drawer gives the view its width back');
  F.assertClean(page);
});
