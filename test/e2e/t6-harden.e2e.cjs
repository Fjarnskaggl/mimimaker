// T6 hardening: three.js only runs if it matches its pinned hash (SRI), and
// the café room stays inside a 60 fps orbit budget.
// Run with: npm run test:e2e
//
// MIMI_PERF_STRICT=1 also asserts measured fps >= 60. Leave it off in CI:
// headless runners draw WebGL in software, which says nothing about a laptop.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');

let URL, server, browser;
const THREE_JS = /\/vendor\/three\/three\.min\.js$/;
const THREE_FILE = require('node:path').join(__dirname, '../../vendor/three/three.min.js');

before(async () => {
  server = await startServer();
  URL = server.url;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

const threeBody = () => fs.readFileSync(THREE_FILE);

async function open({ body = null } = {}) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (body) await page.route(THREE_JS, (r) => r.fulfill({ body, contentType: 'text/javascript' }));
  await page.goto(URL);
  await page.waitForFunction(() => window.mimimaker?.kit, null, { timeout: 8000 });
  page.errors = errors;
  return page;
}

test('three.js loads with a sha512 integrity hash', async () => {
  const page = await open();
  await page.click('#renderer-toggle');
  await page.waitForSelector('.stage[data-renderer=webgl] canvas', { timeout: 15000 });
  const tag = await page.evaluate(() => {
    const s = [...document.scripts].find((x) => /three\.min\.js$/.test(x.src));
    return s && { integrity: s.integrity, src: s.src };
  });
  assert.ok(tag, 'the three.js script tag is in the page');
  assert.match(tag.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.equal(tag.src, `${URL}vendor/three/three.min.js`, 'served with the app, not from a CDN');
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('a tampered three.js is refused and the SVG preview stays', async () => {
  const genuine = threeBody();
  const tampered = Buffer.concat([genuine, Buffer.from('\n;window.__tampered = true;\n')]);
  const page = await open({ body: tampered });
  await page.click('#renderer-toggle');
  await page.waitForSelector('.stage[data-webgl=unavailable]', { timeout: 15000 });
  assert.equal(await page.locator('.stage').getAttribute('data-renderer'), 'svg');
  assert.equal(await page.locator('.stage svg.scene-svg').count(), 1);
  assert.equal(await page.evaluate(() => window.__tampered ?? false), false, 'the tampered script never ran');
  assert.match(await page.locator('.t6-note').innerText(), /SVG/);
  assert.match(await page.locator('.t6-note').innerText(), /checksum/, 'says why it may have been refused');
  assert.deepEqual(page.errors, []);
  await page.close();
});

// The budget behind "60 fps orbit on a mid laptop": an orbit frame of the
// café stays under these counts. They are deterministic, so CI can hold the
// line even though its software WebGL can't hit 60 fps.
// Measured 2026-11-23 (shadow pass included): 112 calls, ~16.7k triangles.
// Since 2026-11-24 orbit frames reuse the shadow maps (test/e2e/perf.e2e.cjs):
// 59 calls, ~4.9k triangles.
const BUDGET = { calls: 120, triangles: 20000, shadowLights: 1, pixelRatio: 2 }; // tightened from 200 calls / 50k triangles when the shadow pass left orbit frames

test('perf budget: orbiting the café stays inside the 60 fps budget', async () => {
  const page = await open();
  await page.click('#renderer-toggle');
  await page.waitForSelector('.stage[data-renderer=webgl] canvas', { timeout: 15000 });
  await page.locator('.rt-card[aria-label="Start from Little café"]').evaluate((e) => { e.click(); e.click(); });
  await page.waitForFunction(() => document.querySelector('.stage').t6viewer?.sample().textures.includes('brick'), null, { timeout: 10000 });
  const hashBefore = await page.evaluate(() => document.querySelector('.stage').t6viewer.sample().hash);
  const b = await page.evaluate(() => document.querySelector('.stage').t6viewer.bench({ frames: 60 }));
  console.log(`café orbit: ${b.fps.toFixed(1)} fps (${b.msPerFrame.toFixed(2)} ms/frame), ${b.calls} draw calls, ${b.triangles} triangles, ${b.shadowLights} shadow lights, pixel ratio ${b.pixelRatio}`);
  assert.equal(b.frames, 60);
  assert.ok(b.yawSpan >= 300, `orbits most of the way round (${b.yawSpan}°)`);
  assert.ok(b.calls > 0 && b.calls <= BUDGET.calls, `draw calls ${b.calls} <= ${BUDGET.calls}`);
  assert.ok(b.triangles > 0 && b.triangles <= BUDGET.triangles, `triangles ${b.triangles} <= ${BUDGET.triangles}`);
  assert.ok(b.shadowLights <= BUDGET.shadowLights, `shadow-casting lights by day ${b.shadowLights} <= ${BUDGET.shadowLights}`);
  assert.ok(b.pixelRatio <= BUDGET.pixelRatio);
  assert.ok(Number.isFinite(b.fps) && b.fps > 0);
  if (process.env.MIMI_PERF_STRICT) assert.ok(b.fps >= 60, `${b.fps.toFixed(1)} fps`);
  // the bench leaves the view where it found it
  const hashAfter = await page.evaluate(() => document.querySelector('.stage').t6viewer.sample().hash);
  assert.equal(hashAfter, hashBefore, 'same picture as before the bench');
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('perf budget: night mode adds at most 12 LED lights and keeps shadows to the sun and windows', async () => {
  const page = await open();
  await page.click('#renderer-toggle');
  await page.waitForSelector('.stage[data-renderer=webgl] canvas', { timeout: 15000 });
  await page.click('#night-toggle');
  const b = await page.evaluate(() => document.querySelector('.stage').t6viewer.bench({ frames: 10 }));
  const s = await page.evaluate(() => document.querySelector('.stage').t6viewer.sample());
  assert.ok(s.pointLights <= 12);
  assert.ok(b.shadowLights <= 1 + s.windowLights, `shadow lights at night ${b.shadowLights}`);
  assert.ok(b.calls <= BUDGET.calls * 2, `night draw calls ${b.calls}`);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('with no network beyond the app’s own host, the fonts and Realistic 3D still load', async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const outside = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**', (r) => {
    const u = r.request().url();
    if (u.startsWith(URL) || /^(data|blob):/.test(u)) return r.continue();
    outside.push(u);
    return r.abort();
  });
  await page.goto(URL);
  await page.waitForFunction(() => window.mimimaker?.kit, null, { timeout: 8000 });
  await page.click('#renderer-toggle');
  await page.waitForSelector('.stage[data-renderer=webgl] canvas', { timeout: 15000 });
  await page.waitForFunction(() => ['Bricolage Grotesque', 'Figtree', 'IBM Plex Mono']
    .every((f) => [...document.fonts].some((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded')), null, { timeout: 8000 });
  assert.deepEqual(outside, [], 'asked for nothing outside the app');
  assert.deepEqual(errors, []);
  await page.close();
});
