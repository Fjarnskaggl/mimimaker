// Numbers from a share link, an opened file or a gallery kit skip the
// inspector's number fields, so the code that reads them must hold them to
// the same ranges: no NaN in a circuit, a cut time or a laser file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS, effectLoad, effectValue, effectWarnings } from '../src/lighting/effects.js';
import { planCircuit } from '../src/lighting/circuit.js';
import { normalizeLighting } from '../src/lighting.js';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { withMaterialDefaults, machineSettings, DEFAULT_MATERIALS, MACHINES } from '../src/materials.js';
import { estimateCutMinutes, formatMinutes } from '../src/make.js';

const wall = (o = {}) => ({ mount: 'wall', wall: 'back', pos: 80, elev: 150, color: 'warm', ...o });
function litKit(leds, supply = 'aa2') {
  const kit = defaultKit();
  kit.lighting.enabled = true;
  kit.lighting.power = { ...kit.lighting.power, wall: 'back', pos: 150, elev: 60, kind: 'battery', supply };
  kit.lighting.leds = leds;
  return kit;
}
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

test('effectValue: a value that is not a number is the effect default; a number is held to its range', () => {
  assert.equal(effectValue({ effect: 'fairy', bulbs: 'lots' }, 'bulbs'), EFFECTS.fairy.defaults.bulbs);
  assert.equal(effectValue({ effect: 'fairy', bulbs: NaN }, 'bulbs'), EFFECTS.fairy.defaults.bulbs);
  assert.equal(effectValue({ effect: 'fairy' }, 'bulbs'), EFFECTS.fairy.defaults.bulbs);
  assert.equal(effectValue({ effect: 'fairy', bulbs: 20 }, 'bulbs'), 20);
  assert.equal(effectValue({ effect: 'fairy', bulbs: 5000 }, 'bulbs'), EFFECTS.fairy.limits.bulbs[1]);
  assert.equal(effectValue({ effect: 'fairy', bulbs: -3 }, 'bulbs'), EFFECTS.fairy.limits.bulbs[0]);
  assert.equal(effectValue({ effect: 'strip', lengthMm: '1m' }, 'lengthMm'), EFFECTS.strip.defaults.lengthMm);
  assert.equal(effectValue({ effect: 'strip', ledsPerM: 0 }, 'ledsPerM'), EFFECTS.strip.limits.ledsPerM[0]);
  assert.equal(effectValue({ effect: 'fan', sizeMm: 'big' }, 'sizeMm'), EFFECTS.fan.defaults.sizeMm);
  assert.equal(effectValue({ effect: 'turntable', sizeMm: 900 }, 'sizeMm'), EFFECTS.turntable.limits.sizeMm[1]);
});

test('loads: bad fairy and strip values give finite currents', () => {
  for (const led of [
    { effect: 'fairy', bulbs: 'lots' }, { effect: 'fairy', bulbs: null, lengthMm: {} },
    { effect: 'strip', lengthMm: '1m' }, { effect: 'strip', ledsPerM: 'many' },
    { color: 'warm', duty: 'half' },
  ]) {
    const load = effectLoad(led);
    assert.ok(finite(load.mA) && finite(load.duty) && finite(load.bulbs), JSON.stringify(led));
  }
  assert.equal(effectLoad({ effect: 'fairy', bulbs: 5000 }).bulbs, EFFECTS.fairy.limits.bulbs[1]);
});

test('circuit: a load whose current is not a number counts as its LED, so the checks still work', () => {
  const c = planCircuit([{ color: 'warm', mA: NaN }, { color: 'warm', mA: 'x', duty: NaN, bulbs: 'y' }], 'aa2');
  assert.ok(finite(c.totalMA) && finite(c.averageMA) && finite(c.bulbs));
  assert.equal(c.totalMA, 2 * planCircuit([{ color: 'warm' }], 'aa2').totalMA);
});

test('circuit: a kit with a fairy string of "lots" bulbs is still checked against its coin cell', () => {
  const c = compileKit(litKit([wall({ effect: 'fairy', bulbs: 'lots' }), wall({ effect: 'fairy', bulbs: 5000, pos: 40 })], 'cr2032')).lighting.circuit;
  assert.ok(finite(c.totalMA));
  assert.equal(c.status, 'error', 'too much for a coin cell');
  assert.doesNotMatch(c.lifeText, /plugged in/);
});

test('circuit: a battery circuit with nothing drawn on average does not claim to be plugged in', () => {
  const c = planCircuit([{ color: 'warm', duty: 0 }], 'aa2');
  assert.doesNotMatch(c.lifeText, /plugged in/);
  assert.match(planCircuit([{ color: 'warm' }], 'usb').lifeText, /plugged in/, 'USB still says so');
});

test('warnings: a fairy string length that is not a number gives no NaN in the text', () => {
  const place = { face: 'back', mount: 'wall', start: 10, span: 200 };
  for (const w of effectWarnings({ effect: 'fairy', lengthMm: 'long' }, place, 'L1')) assert.doesNotMatch(w.msg, /NaN|undefined/);
  for (const w of effectWarnings({ effect: 'strip', lengthMm: 'long', ledsPerM: 'x' }, place, 'L1')) assert.doesNotMatch(w.msg, /NaN|undefined/);
});

test('normalizeLighting: LED effect numbers are cleaned, and absent ones stay absent', () => {
  const L = normalizeLighting({ leds: [
    wall({ effect: 'fairy', bulbs: 'lots', lengthMm: 1e9 }), wall({ effect: 'strip', ledsPerM: 30 }), wall({ effect: 'fan', sizeMm: 'big' }),
  ] });
  assert.equal(L.leds[0].bulbs, EFFECTS.fairy.defaults.bulbs);
  assert.equal(L.leds[0].lengthMm, EFFECTS.fairy.limits.lengthMm[1]);
  assert.equal(L.leds[1].ledsPerM, 30);
  assert.equal('lengthMm' in L.leds[1], false);
  assert.equal(L.leds[2].sizeMm, EFFECTS.fan.defaults.sizeMm);
  const good = [wall({ effect: 'fairy', bulbs: 20, lengthMm: 1000 })];
  assert.deepEqual(normalizeLighting({ leds: structuredClone(good) }).leds, good, 'good values are left as they are');
});

test('fan and turntable sizes that are not numbers still build their parts', () => {
  const r = compileKit(litKit([{ mount: 'floor', x: 100, y: 100, effect: 'turntable', sizeMm: 'big' }]));
  for (const p of r.parts) for (const poly of p.polys) for (const [x, y] of poly) assert.ok(finite(x) && finite(y), p.name);
});

test('materials: laser settings that are not positive numbers fall back to the preset; kerf is held to 0–1 mm', () => {
  const chip = DEFAULT_MATERIALS.find((m) => m.id === 'chip2');
  const preset = withMaterialDefaults(chip).laser;
  const d = withMaterialDefaults({ ...chip, laser: { speed: 0, passes: 'x', power: -5, kerf: 5 } });
  assert.equal(d.laser.speed, preset.speed);
  assert.equal(d.laser.passes, preset.passes);
  assert.equal(d.laser.power, preset.power);
  assert.equal(d.laser.kerf, 1);
  assert.equal(withMaterialDefaults({ ...chip, laser: { power: 500, passes: 99 } }).laser.power, 100);
  assert.equal(withMaterialDefaults({ ...chip, laser: { passes: 99 } }).laser.passes, 20);
  assert.equal('kerf' in withMaterialDefaults({ ...chip, laser: { kerf: 'thin' } }).laser, false, 'a bad kerf leaves the machine kerf in charge');
  assert.equal(withMaterialDefaults({ ...chip, laser: { kerf: 0.15 } }).laser.kerf, 0.15);
  assert.equal(machineSettings({ ...chip, laser: { kerf: 5 } }, MACHINES.laser).kerf, 1);
  assert.equal(machineSettings({ ...chip, laser: { kerf: 'thin' } }, MACHINES.laser).kerf, MACHINES.laser.kerf);
});

test('materials: Cricut and Silhouette settings that are not numbers fall back; dials are held to their range', () => {
  const chip = DEFAULT_MATERIALS.find((m) => m.id === 'chip2');
  const d = withMaterialDefaults({ ...chip, passes: 'lots', speed: -3 });
  assert.equal(d.passes, chip.passes);
  assert.equal(d.speed, chip.speed);
  assert.equal(withMaterialDefaults({ ...chip, passes: 500 }).passes, 50);
  const s = withMaterialDefaults({ ...chip, silhouette: { speed: 99, passes: 'x' } }).silhouette;
  assert.equal(s.speed, 30);
  assert.equal(s.passes, withMaterialDefaults(chip).silhouette.passes);
  for (const m of DEFAULT_MATERIALS) assert.deepEqual(withMaterialDefaults(withMaterialDefaults(m)), withMaterialDefaults(m), `${m.id} is stable`);
});

test('cut time: a kit with a laser speed of 0 gives a real time, not NaN', () => {
  const kit = defaultKit();
  kit.machine = 'laser';
  kit.materials = kit.materials.map((m) => ({ ...m, laser: { speed: 0, passes: 'x' } }));
  const c = compileKit(kit);
  for (const sh of c.sheets) {
    const t = formatMinutes(estimateCutMinutes(sh, MACHINES.laser));
    assert.doesNotMatch(t, /NaN|Infinity/, t);
  }
});
