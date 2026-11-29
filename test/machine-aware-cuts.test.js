// The fit test and the build time know which machine cuts the kit: a laser's
// fit test is kerf-compensated in its own colours, and the parts list times
// the cut at that machine's speed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitCoupon, couponSVG, estimateCutMinutes } from '../src/make.js';
import { LASER_COLORS } from '../src/export/laser.js';
import { MACHINES, DEFAULT_MATERIALS, machineSettings } from '../src/materials.js';
import { billOfMaterials } from '../src/build/bom.js';
import { guideHTML } from '../src/guide.js';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';

const chip = DEFAULT_MATERIALS.find((m) => m.id === 'chip2');
const group = (svg, id) => svg.match(new RegExp(`<g id="${id}"[^>]*>([\\s\\S]*?)</g>`));
const stroke = (svg, id) => group(svg, id)?.[0].match(/stroke="([^"]+)"/)[1];
/** The cut path's points, in the coupon's own mm (the SVG adds a 5 mm margin). */
const cutPoints = (svg, id = 'cut') => [...group(svg, id)[1].matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]) - 5, Number(m[2]) - 5]);
const close = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;

test('fit test: a Cricut or Silhouette coupon is as before (black cut, blue pen numbers)', () => {
  for (const machine of [undefined, MACHINES.maker, MACHINES.cameo]) {
    const svg = couponSVG(chip, machine);
    assert.equal(stroke(svg, 'cut'), '#000000');
    assert.equal(stroke(svg, 'draw'), '#1e63c6');
    assert.equal(svg, couponSVG(chip), 'the same file as with no machine');
  }
});

test('fit test: a laser coupon cuts in the laser cut colour and engraves its numbers', () => {
  const svg = couponSVG(chip, MACHINES.laser);
  assert.equal(stroke(svg, 'cut'), LASER_COLORS.cut);
  assert.equal(stroke(svg, 'engrave'), LASER_COLORS.engrave);
  assert.equal(group(svg, 'draw'), null, 'no pen layer, which a laser would read as a cut');
  assert.match(svg, /kerf/i, 'the file says it is kerf-compensated');
});

test('fit test: a laser coupon is kerf-compensated, so each slot comes out at the width it is labelled', () => {
  for (const [machine, mat] of [[MACHINES.laser, chip], [{ ...MACHINES.laser, kerf: 0.25 }, chip], [MACHINES.laser, { ...chip, laser: { kerf: 0.2 } }]]) {
    const kerf = machineSettings(mat, machine).kerf;
    assert.ok(kerf > 0);
    const c = fitCoupon(mat);
    const pts = cutPoints(couponSVG(mat, machine));
    // the grown outline starts kerf/2 left of the coupon's own x = 0
    const raw = pts.map(([x]) => x), xs = raw.map((x) => x - Math.min(...raw) - kerf / 2);
    assert.ok(close(Math.max(...xs) - Math.min(...xs), c.w + kerf), `outline grows by the kerf (${kerf} mm)`);
    for (const s of c.slots) {
      // the slot's walls are pulled in by kerf/2 each, so the beam's burn opens it back to s.width
      const left = s.x - (s.width - kerf) / 2, right = s.x + (s.width - kerf) / 2;
      assert.ok(xs.some((x) => close(x, left)) && xs.some((x) => close(x, right)), `slot ${s.index} at ${(s.width - kerf).toFixed(3)} mm path width`);
    }
  }
});

test('build time: the parts list times the cut on the kit\'s own machine', () => {
  for (const machine of ['maker', 'laser', 'cameo']) {
    const kit = { ...defaultKit(), machine };
    const compiled = compileKit(kit);
    const bom = billOfMaterials(kit, compiled);
    const expected = compiled.sheets.reduce((t, s) => t + estimateCutMinutes(s, compiled.machine), 0);
    assert.ok(close(bom.time.cutMin, expected), `${machine}: ${bom.time.cutMin} vs ${expected}`);
  }
  const laser = compileKit({ ...defaultKit(), machine: 'laser' });
  const cricut = compileKit({ ...defaultKit(), machine: 'maker' });
  assert.ok(billOfMaterials({ ...defaultKit(), machine: 'laser' }, laser).time.cutMin < billOfMaterials(defaultKit(), cricut).time.cutMin, 'a laser cuts chipboard faster');
});

test('build time: the guide shows the laser cut time for a laser kit', () => {
  const kit = { ...defaultKit(), machine: 'laser' };
  const compiled = compileKit(kit);
  const { time } = billOfMaterials(kit, compiled);
  const html = guideHTML(kit, compiled);
  const fmt = (min) => { const m = Math.max(1, Math.round(min)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
  const laserCut = compiled.sheets.reduce((t, s) => t + estimateCutMinutes(s, compiled.machine), 0);
  assert.ok(close(time.cutMin, laserCut));
  assert.ok(html.includes(`cutting ${fmt(laserCut)}`), 'the guide quotes the laser time');
});
