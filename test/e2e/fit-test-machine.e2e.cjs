// The Fit test button on Make downloads a coupon for the chosen machine: a
// kerf-compensated red-cut file for a laser, the usual black-cut file for a
// Cricut. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

async function fitTest(machineLabel) {
  const page = await F.openApp(browser, URL);
  await page.click('[data-step=make]');
  if (machineLabel) await page.locator('label', { hasText: 'Cutting machine' }).locator('select').selectOption({ label: machineLabel });
  const btn = page.locator('.calib-card button', { hasText: 'Fit test' }).first();
  await btn.waitFor();
  const file = await F.download(page, () => btn.click());
  assert.deepEqual(page.problems(), []);
  await page.context().close();
  return { name: file.name, svg: file.body.toString('utf8') };
}

test('fit test on a laser: red kerf-compensated cut, engraved numbers, no pen layer', async () => {
  const { name, svg } = await fitTest('Laser cutter (generic)');
  assert.match(name, /^fit-test-.+\.svg$/);
  assert.match(svg, /<g id="cut"[^>]*stroke="#ff0000"/);
  assert.match(svg, /<g id="engrave"[^>]*stroke="#000000"/);
  assert.doesNotMatch(svg, /<g id="draw"/);
  assert.match(svg, /kerf/i);
});

test('fit test on a Cricut: the black-cut file with pen numbers, as before', async () => {
  const { svg } = await fitTest(null);
  assert.match(svg, /<g id="cut"[^>]*stroke="#000000"/);
  assert.match(svg, /<g id="draw"[^>]*stroke="#1e63c6"/);
});
