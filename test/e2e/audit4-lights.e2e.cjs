// Audit 4, lights: in Realistic 3D at night the café's ceiling lights are in
// the scene, and each can be found and clicked on the Light step (they face
// down and the camera is above them, so they must be drawn from both sides).
//
// Where cdnjs can't be reached, set MIMI_THREE_JS to three@0.128.0's
// build/three.min.js (see docs/threads/README.md).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const { openApp, assertClean, shot } = require('./flow-helpers.cjs');

let server, browser;
before(async () => { server = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

test('Realistic 3D at night: the café\'s ceiling lights show and can be picked', async () => {
  const page = await openApp(browser, server.url, { webgl: true });
  await page.evaluate(async () => {
    const { applyRoomType } = await import('/src/templates.js');
    const cur = window.mimimaker.kit;
    const next = applyRoomType(JSON.parse(JSON.stringify(cur)), 'cafe');
    for (const k of Object.keys(cur)) delete cur[k];
    Object.assign(cur, next);
    window.mimimaker.refresh();
  });
  const leds = await page.evaluate(() => window.mimimaker.kit.lighting.leds.map((l) => l.mount));
  assert.deepEqual(leds, ['ceiling', 'ceiling', 'ceiling']);
  // by night on Design, as the reviewer saw it, then on the Light step (always night)
  await page.click('#night-toggle');
  await page.waitForFunction(() => document.querySelector('.stage').t6viewer?.shown().night === true, null, { timeout: 10000 });
  await shot(page, 'audit4-cafe-design-night');
  await page.click('[data-step=light]');
  await page.waitForFunction(() => document.querySelector('.stage').t6viewer?.shown().night === true, null, { timeout: 10000 });
  const lit = await page.evaluate(() => document.querySelector('.stage').t6viewer.sample().pointLights);
  assert.equal(lit, 3, 'each ceiling light lights the room');
  await shot(page, 'audit4-cafe-night');
  for (const index of [0, 1, 2]) {
    const p = await page.evaluate((i) => document.querySelector('.stage').t6pickPoint({ kind: 'led', index: i }), index);
    assert.ok(p, `ceiling light ${index} is visible and pickable`);
    await page.mouse.click(p.x, p.y);
    assert.equal(await page.locator('#sidebar .insp-kind').first().textContent(), 'Light');
    assert.equal((await page.evaluate(() => document.querySelector('.stage').t6viewer.shown())).selectedLed, index);
    await page.click('[data-action=back]');
  }
  assertClean(page);
  await page.close();
});
