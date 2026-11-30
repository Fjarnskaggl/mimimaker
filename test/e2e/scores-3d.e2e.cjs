// Score lines (drawer fronts, doors, piano keys) show in both 3D views.
// Run with: npm run test:e2e (set MIMI_THREE_JS where the CDN can't be reached).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const { openApp, frames, assertClean } = require('./flow-helpers.cjs');

let server, browser;
before(async () => { server = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

async function only(page, type, params = {}) {
  await page.evaluate(([t, p]) => {
    const k = window.mimimaker.kit;
    k.items.splice(0, k.items.length, { type: t, params: p, material: 'chip15', x: 100, y: 60, rot: 0 });
    window.mimimaker.refresh();
  }, [type, params]);
  await frames(page, 3);
}

test('Realistic view: a cabinet\'s drawer lines are drawn as line objects', async () => {
  const page = await openApp(browser, server.url, { webgl: true });
  await only(page, 'cabinet', { w: 90, d: 45, h: 85, style: 'drawers', count: 3 });
  const s = await page.evaluate(() => document.querySelector('.stage').t6viewer.sample());
  assert.ok(s.scoreObjects >= 1, `score line objects: ${s.scoreObjects}`);
  assert.ok(s.scoreSegments >= 2, `score segments: ${s.scoreSegments}`);
  await only(page, 'cabinet', { w: 90, d: 45, h: 85, style: 'drawers', count: 6 });
  const s6 = await page.evaluate(() => document.querySelector('.stage').t6viewer.sample());
  assert.ok(s6.scoreSegments >= s.scoreSegments + 3, `more drawers, more lines (${s.scoreSegments} -> ${s6.scoreSegments})`);
  // the draw shows them: the cabinet front differs from a plain one
  await only(page, 'cabinet', { w: 90, d: 45, h: 85, style: 'plain', count: 3 });
  const plain = await page.evaluate(() => document.querySelector('.stage').t6viewer.sample());
  assert.equal(plain.scoreSegments, 0, 'a plain front has none');
  assertClean(page);
  await page.context().close();
});

test('Sketch view: a cabinet\'s drawer lines are in the SVG', async () => {
  const page = await openApp(browser, server.url, { webgl: false });
  await only(page, 'cabinet', { w: 90, d: 45, h: 85, style: 'drawers', count: 3 });
  const n = await page.locator('.stage svg.scene-svg path.scores').count();
  assert.ok(n >= 1, `score paths: ${n}`);
  assertClean(page);
  await page.context().close();
});
