// The Sketch 3D view draws boards with their thickness: the default kit's
// armchair shows edge strips on every board, its laminated arms close up into
// solid blocks, and nothing on the page errors. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

test('sketch view: the default kit\'s armchair is drawn as solid boards', async () => {
  const page = await F.openApp(browser, URL);
  await page.waitForSelector('.stage svg.scene-svg path[data-item]');
  // at 1:24, where the armchair's arms are thin enough to be laminated layers
  await page.evaluate(() => { window.mimimaker.kit.scale = 24; window.mimimaker.refresh(); });
  await F.frames(page, 3);
  const got = await page.evaluate(() => {
    const m = window.mimimaker;
    const i = m.kit.items.findIndex((it) => it.type === 'armchair');
    const faces = m.compiled.faces3d.filter((f) => f.item === i && f.layer === 2);
    const armParts = new Set(m.compiled.parts.filter((p) => /arm layer/.test(p.name)).map((p) => p.id));
    const svg = document.querySelector('.stage svg.scene-svg');
    const drawn = [...svg.querySelectorAll(`path[data-item="${i}"]`)];
    return {
      i, faces: faces.length, solid: faces.filter((f) => f.thickness > 0).length, arms: faces.filter((f) => armParts.has(f.part)).length,
      paths: drawn.length, fills: new Set(drawn.map((p) => p.getAttribute('fill'))).size,
    };
  });
  assert.ok(got.i >= 0, 'the default kit has an armchair');
  assert.ok(got.arms >= 4, `${got.arms} arm layers`);
  // every solid board shows its face plus at least one edge strip
  assert.ok(got.paths >= got.faces + got.solid, `${got.paths} paths for ${got.faces} faces (${got.solid} solid)`);
  assert.ok(got.fills >= 3, 'faces and darker edge strips');
  F.assertClean(page, 'drawing the sketch view');
  await page.close();
});
