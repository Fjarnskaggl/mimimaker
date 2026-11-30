// Tables and seats stand on legs, not solid waterfall sides; the bed has a
// mattress, legs and a pillow; the toilet has a shaped bowl, a seat and a
// tank; the bathtub has a rim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, defaultMaterialFor } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { soloKit, attachmentReport } from '../src/build/attach.js';

const base = defaultKit();
function compileSolo(type, params = {}, material) {
  const kit = soloKit(base, type, params, material ?? defaultMaterialFor(CATALOG[type], base.materials));
  return { kit, c: compileKit(kit) };
}
const mine = (c) => { const g = c.groups.at(-1).title; return c.parts.filter((p) => p.group === g); };
const names = (c) => mine(c).map((p) => p.name);
const NEW = ['table', 'desk', 'bench', 'chair', 'bed', 'toilet', 'bathtub'];
const sizes = (def) => [{}, Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.min])), Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.max]))];

/** How much of the floor under the piece its parts cover (0–1), in a grid. */
function floorCover(c) {
  const ids = new Set(mine(c).map((p) => p.id));
  const faces = c.faces3d.filter((f) => ids.has(f.part));
  const pts = faces.flatMap((f) => f.polys[0]);
  const z0 = Math.min(...pts.map((q) => q[2]));
  const low = faces.filter((f) => f.polys[0].some((q) => q[2] < z0 + 0.5));
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let hit = 0, n = 0;
  for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) {
    const x = x0 + ((i + 0.5) / 30) * (x1 - x0), y = y0 + ((j + 0.5) / 30) * (y1 - y0);
    n++;
    if (low.some((f) => {
      const q = f.polys[0].filter((p) => p[2] < z0 + 0.5);
      if (q.length < 2) return false;
      const qx = q.map((p) => p[0]), qy = q.map((p) => p[1]);
      return x >= Math.min(...qx) - 0.2 && x <= Math.max(...qx) + 0.2 && y >= Math.min(...qy) - 0.2 && y <= Math.max(...qy) + 0.2;
    })) hit++;
  }
  return hit / n;
}

test('tables, desks, benches and chairs stand on four legs', () => {
  for (const type of ['table', 'desk', 'bench', 'chair']) {
    for (const m of [undefined, 'card110']) {
      const { c } = compileSolo(type, {}, m);
      const legs = new Set(names(c).filter((n) => /^Leg \d/.test(n)).map((n) => n.match(/^Leg (\d)/)[1]));
      assert.equal(legs.size, 4, `${type} in ${m}: ${names(c).join(', ')}`);
      assert.ok(floorCover(c) < 0.35, `${type} in ${m}: covers ${floorCover(c).toFixed(2)} of its floor`);
    }
  }
});

test('the desk has a drawer pedestal', () => {
  const { c } = compileSolo('desk');
  const ped = mine(c).filter((p) => /^Drawers/.test(p.name));
  assert.ok(ped.length, names(c).join(', '));
  assert.ok(ped.some((p) => p.scores.length >= 2), 'drawer lines');
});

test('the bed has legs, a mattress line and a pillow', () => {
  const { c } = compileSolo('bed');
  const n = names(c).join(', ');
  assert.match(n, /Mattress/);
  assert.match(n, /Pillow/);
  assert.equal(new Set(names(c).filter((x) => /^Leg \d/.test(x)).map((x) => x.match(/^Leg (\d)/)[1])).size, 4, n);
  const mat = c.faces3d.filter((f) => mine(c).some((p) => p.id === f.part && /Mattress/.test(p.name)));
  assert.ok(mat.every((f) => f.paint), 'the mattress is linen, not the frame colour');
});

test('the toilet has a round bowl, a seat and a tank', () => {
  const { c } = compileSolo('toilet');
  const n = names(c).join(', ');
  assert.match(n, /Bowl (side|layer)/);
  assert.match(n, /Seat/);
  assert.match(n, /Tank/);
  const white = c.faces3d.filter((f) => mine(c).some((p) => p.id === f.part));
  assert.ok(white.every((f) => f.paint), 'porcelain white');
});

test('the bathtub has a rim with a rounded opening', () => {
  const { c } = compileSolo('bathtub');
  const rim = mine(c).find((p) => /Rim/.test(p.name));
  assert.ok(rim, names(c).join(', '));
  assert.equal(rim.polys.length, 2, 'outline and opening');
  assert.ok(rim.polys[1].length > 8, 'the opening is rounded');
});

test('the reworked pieces build at every size, in board and card', () => {
  for (const type of NEW) {
    const def = CATALOG[type];
    for (const m of [undefined, 'card110', 'bass16']) {
      for (const params of sizes(def)) {
        const kit = soloKit(base, type, params, m ?? defaultMaterialFor(def, base.materials));
        const c = compileKit(kit);
        const [r] = attachmentReport(kit, c);
        const tag = `${type} ${m ?? 'default'} ${JSON.stringify(params)}`;
        assert.deepEqual(r.floating.map((p) => p.name), [], `${tag} floats`);
        assert.deepEqual(r.crossings, [], `${tag} crossings`);
      }
    }
  }
});

/** The lowest point of a piece's parts, above the room floor (mm). */
function lift(c) {
  const ids = new Set(mine(c).map((p) => p.id));
  const zs = c.faces3d.filter((f) => ids.has(f.part)).flatMap((f) => f.polys[0].flatMap((q) => [q[2], q[2] - f.n[2] * (f.thickness || 0)]));
  const floor = Math.min(...c.faces3d.filter((f) => f.layer === 0 && Math.abs(f.n[2]) > 0.99).flatMap((f) => f.polys[0].map((q) => q[2])));
  return Math.min(...zs) - floor;
}

test('without room for legs, seats and beds still stand on the floor', () => {
  for (const [type, params, scale] of [['chair', { w: 30, d: 30 }, 24], ['chair', {}, 48], ['bed', { w: 60, d: 120, h: 15 }, 87], ['table', { w: 20, d: 20, h: 20 }, 24]]) {
    const kit = soloKit(base, type, params, 'chip2');
    kit.scale = scale;
    const c = compileKit(kit);
    assert.ok(lift(c) < 3, `${type} 1:${scale} ${JSON.stringify(params)} starts ${lift(c).toFixed(1)} mm up`);
  }
});

test('short legs are dropped rather than laminated across their height', () => {
  for (const [type, params, m] of [['bed', { h: 30 }, 'chip15'], ['bed', { w: 220, d: 240, h: 48, head: 40 }, 'bass16'], ['bench', { h: 10 }, 'bass16']]) {
    const kit = soloKit(base, type, params, m);
    const c = compileKit(kit);
    const [r] = attachmentReport(kit, c);
    assert.deepEqual(r.crossings, [], `${type} ${JSON.stringify(params)}`);
    assert.deepEqual(c.warnings.filter((w) => /Leg \d/.test(w.msg)).map((w) => w.msg), []);
  }
});

test('the toilet seat ring is never narrower than the cutter manages', async () => {
  const { narrowestStrip } = await import('../src/geometry.js');
  for (const params of [{}, { w: 30, d: 80 }, { w: 50, d: 50 }]) {
    for (const m of ['chip2', 'card110']) {
      const kit = soloKit(base, 'toilet', params, m);
      const c = compileKit(kit);
      const seat = mine(c).find((p) => p.name === 'Seat');
      assert.ok(narrowestStrip(seat.polys) >= (m === 'chip2' ? 3 : 1.5) - 0.01, `${m} ${JSON.stringify(params)}: ${narrowestStrip(seat.polys).toFixed(2)}`);
    }
  }
});

test('the desk guide attaches the legs and drawers to the top, not the left legs to the drawers', async () => {
  const { buildSteps } = await import('../src/build/steps.js');
  const { kit, c } = compileSolo('desk');
  const text = buildSteps(kit, c).map((s) => s.text.join(' ')).join('\n');
  assert.doesNotMatch(text, /leg 1 to the drawers/i);
});
