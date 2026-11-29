// A Realistic 3D viewer that has been closed draws nothing more, even when a
// texture image it asked for arrives afterwards or the app hands it a scene.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

test('a disposed viewer never renders again, whatever arrives after', async () => {
  const page = await F.openApp(browser, URL, { webgl: true });
  await page.waitForSelector('#sidebar #texture-picker', { state: 'visible' });
  const floorMat = await page.evaluate(() => window.mimimaker.kit.room.floor.material);
  const result = await page.evaluate(async (mat) => {
    const v = document.querySelector('.stage').t6viewer;
    // a texture this viewer hasn't loaded yet: its image arrives a moment later
    const sel = document.querySelector(`#texture-picker select[data-material="${mat}"]`);
    sel.value = 'tiles';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    v.dispose();
    const frames = v.stats().frames;
    v.update([], {}); // a late scene from the app does nothing either
    await new Promise((r) => setTimeout(r, 800)); // long enough for the image and any repaint
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    return { before: frames, after: v.stats().frames };
  }, floorMat);
  assert.equal(result.after, result.before, 'no frame drawn after dispose');
  assert.deepEqual(page.problems().filter((p) => !/WebGL|context/i.test(p)), []);
  await page.context().close();
});
