// Round pieces: a `prism` component stands an outline (a circle, an arch, any
// shape) up to a height. In card it is a strip curled round two caps; in
// board it is a stack of laminated layers. The cake and pie are round, and the
// bar stool and café table stand on a pedestal instead of solid sides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, defaultMaterialFor } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { soloKit, attachmentReport } from '../src/build/attach.js';
import { validatePiece } from '../src/pieces/schema.js';
import { loadPiece } from '../src/pieces/load.js';
import { narrowestStrip, bbox } from '../src/geometry.js';

const base = defaultKit();
function compileSolo(type, params = {}, material) {
  const kit = soloKit(base, type, params, material ?? defaultMaterialFor(CATALOG[type], base.materials));
  return { kit, c: compileKit(kit) };
}
const mine = (c) => { const g = c.groups.at(-1).title; return c.parts.filter((p) => p.group === g); };
const facesOf = (c, ids) => c.faces3d.filter((f) => ids.has(f.part));
/** Plan footprint of the drawn faces: convex hull area over bounding-box area (a square is 1, a circle 0.79). */
function fill(faces) {
  const pts = faces.flatMap((f) => f.polys[0]).map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length >= 2 && cr(h.at(-2), h.at(-1), q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  const hull = [...half(pts), ...half([...pts].reverse())];
  let area = 0;
  for (let i = 0; i < hull.length; i++) { const [a, b] = [hull[i], hull[(i + 1) % hull.length]]; area += a[0] * b[1] - b[0] * a[1]; }
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  return Math.abs(area / 2) / ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)));
}

const DRUM = {
  id: 'drum', label: 'Drum', theme: 'Test', placement: 'floor', mat: 'card',
  params: [{ key: 'w', label: 'W', type: 'number', min: 10, max: 60, unit: 'cm' }, { key: 'h', label: 'H', type: 'number', min: 5, max: 40, unit: 'cm' }],
  defaults: { w: 30, h: 20 }, size: ['w', 'w', 'h'],
  components: [{ kind: 'prism', name: 'Drum', outline: { circle: ['w / 2', 'w / 2', 'w / 2', 32] }, h: 'h' }],
};

test('a prism is a valid component and loads', () => {
  assert.deepEqual(validatePiece(DRUM), []);
  const bad = structuredClone(DRUM);
  bad.components[0].outline = { blob: [1] };
  assert.match(validatePiece(bad).join('\n'), /outline/);
  const piece = loadPiece(DRUM);
  const [c] = piece.build({ w: 12, h: 8 }, { t: 0.3, mf: 1.5 });
  assert.equal(c.kind, 'prism');
  assert.equal(c.h, 8);
  assert.ok(c.outline.length >= 32);
});

test('a round cake and pie: drawn round, not as cubes', () => {
  for (const kind of ['cake', 'pie']) {
    for (const m of ['card110', 'bass16']) {
      const { c } = compileSolo('bakery', { kind }, m);
      const ids = new Set(mine(c).map((p) => p.id));
      const r = fill(facesOf(c, ids));
      assert.ok(r < 0.85, `${kind} in ${m}: fills ${r.toFixed(2)} of its box`);
    }
  }
});

test('in card a prism is a strip with glue tabs plus two caps; in board a stack of layers', () => {
  const { c } = compileSolo('bakery', { kind: 'cake' }, 'card110');
  const names = mine(c).map((p) => p.name);
  assert.ok(names.some((n) => /^Cake side/.test(n)), names.join(', '));
  assert.equal(names.filter((n) => /^Cake (top|bottom)$/.test(n)).length, 2, names.join(', '));
  const strip = mine(c).find((p) => /^Cake side/.test(p.name));
  const circ = Math.PI * Math.max(...mine(c).filter((p) => /^Cake top$/.test(p.name)).map((p) => p.w));
  assert.ok(strip.w > circ * 0.97, `strip ${strip.w.toFixed(1)} mm long wraps the ${circ.toFixed(1)} mm round`);
  assert.ok(strip.scores.length > 4, 'fold lines for the tabs');
  const b = compileSolo('bakery', { kind: 'cake' }, 'bass16').c;
  assert.ok(mine(b).filter((p) => /^Cake layer \d+$/.test(p.name)).length >= 2);
});

test('the cake has icing on top and the pie a lattice crust, in their own colours', () => {
  const { c } = compileSolo('bakery', { kind: 'cake' });
  const icing = mine(c).find((p) => /icing/i.test(p.name));
  assert.ok(icing, 'an icing part');
  const f = c.faces3d.find((x) => x.part === icing.id);
  assert.equal(f.paint, true);
  const p = compileSolo('bakery', { kind: 'pie' }).c;
  const lid = mine(p).find((x) => /crust|lattice/i.test(x.name));
  assert.ok(lid && lid.scores.length >= 4, 'a lattice crust with score lines');
});

test('the bar stool and café table stand on a pedestal, not solid sides', () => {
  for (const type of ['stool', 'cafetable']) {
    for (const m of [undefined, 'card110']) {
      const { c } = compileSolo(type, {}, m);
      assert.ok(c.hardware.some((h) => h.item === 0 && /column|pedestal/i.test(h.name)), `${type}: a column`);
      const names = mine(c).map((p) => p.name).join(', ');
      assert.doesNotMatch(names, /\b(left|right)\b/, `${type}: no side panels (${names})`);
      assert.match(names, /Base/, type);
    }
  }
});

test('the round pieces build: every part held, nothing through anything, no thin strips', () => {
  for (const type of ['bakery', 'stool', 'cafetable']) {
    const def = CATALOG[type];
    for (const m of [undefined, 'card110', 'bass16']) {
      for (const params of [{}, Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.min])), Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.max]))]) {
        const kit = soloKit(base, type, params, m ?? defaultMaterialFor(def, base.materials));
        const c = compileKit(kit);
        const [r] = attachmentReport(kit, c);
        assert.deepEqual(r.floating.map((p) => p.name), [], `${type} ${m} ${JSON.stringify(params)} floats`);
        assert.deepEqual(r.crossings, [], `${type} ${m} ${JSON.stringify(params)} crossings`);
      }
    }
  }
});

test('the build guide curls a card prism up from its strip and caps, in one step', async () => {
  const { buildSteps } = await import('../src/build/steps.js');
  const { kit, c } = compileSolo('bakery', { kind: 'cake' }, 'card110');
  const steps = buildSteps(kit, c);
  const parts = mine(c);
  const strip = parts.find((p) => /^Cake side/.test(p.name)), caps = parts.filter((p) => /^Cake (top|bottom)$/.test(p.name));
  const step = steps.find((s) => s.parts.includes(strip.id));
  assert.ok(step, 'a step for the strip');
  for (const cap of caps) assert.ok(step.parts.includes(cap.id), `cap #${cap.id} in the same step`);
  assert.match(step.text.join(' '), /curl/i);
  assert.ok(!steps.some((s) => /Glue the cake side/i.test(s.text.join(' '))), 'not a loose flat');
});

test('a one-layer stack is not called a stack', async () => {
  const { buildSteps } = await import('../src/build/steps.js');
  const { kit, c } = compileSolo('stool', {}, 'bass16');
  const base = mine(c).filter((p) => /^Base layer/.test(p.name));
  if (base.length === 1) {
    const text = buildSteps(kit, c).filter((s) => s.parts.includes(base[0].id)).map((s) => s.text.join(' ')).join(' ');
    assert.doesNotMatch(text, /into a stack/);
  }
});

test('a prism outline cannot be switched off with when', () => {
  const bad = structuredClone(DRUM);
  bad.components[0].outline = { when: 'w > 100', circle: ['w / 2', 'w / 2', 'w / 2'] };
  assert.match(validatePiece(bad).join('\n'), /outline/);
});
