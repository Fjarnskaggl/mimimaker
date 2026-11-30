// Score lines (drawer fronts, doors, piano keys, cushion splits) reach the 3D
// faces, on the visible side of the board, and the Sketch view draws them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit } from '../src/kit.js';
import { defaultKit, CATALOG } from '../src/catalog.js';
import { renderScene } from '../src/preview3d.js';
import { buildSteps } from '../src/build/steps.js';
import { explodedFaces } from '../src/build/exploded.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function one(type, params = {}, material) {
  const def = CATALOG[type];
  const kit = defaultKit();
  kit.scale = 24;
  kit.openings = [];
  kit.lighting = { ...kit.lighting, enabled: false, leds: [] };
  kit.items = [{ type, params: { ...def.defaults, ...params }, material: material || (def.mat === 'card' ? 'card110' : 'chip15'), x: 10, y: 10, rot: 0 }];
  const compiled = compileKit(kit);
  return { kit, compiled, faces: compiled.faces3d.filter((f) => f.item === 0) };
}
const partNamed = (compiled, name) => compiled.parts.find((p) => p.name === name);
const faceOf = (faces, id) => faces.find((f) => f.part === id);
// how far points lie beyond the item along a direction: 0 = on its outer surface
const extent = (faces, dir) => Math.max(...faces.flatMap((f) => f.polys.flat().flatMap((q) => [dot(q, dir), dot(sub(q, f.n.map((v) => v * (f.thickness || 0))), dir)])));

test('the cabinet front face carries its drawer lines in 3D, on the outside of the board', () => {
  const { compiled, faces } = one('cabinet');
  const part = partNamed(compiled, 'Cabinet front');
  assert.equal(part.scores.length, 2, 'three drawers: two score lines on the cut part');
  const f = faceOf(faces, part.id);
  assert.ok(f, 'the front has a face');
  assert.ok(Array.isArray(f.scores), 'the face carries score polylines');
  assert.equal(f.scores.length, part.scores.length);
  const o = f.polys[0][0];
  // the board's front, not the paper handles glued on it
  const handles = new Set(compiled.parts.filter((p) => /^Handle/.test(p.name)).map((p) => p.id));
  const front = extent(faces.filter((x) => !handles.has(x.part)), [0, -1, 0]);
  for (const line of f.scores) {
    assert.ok(line.length >= 2);
    for (const p of line) {
      assert.equal(p.length, 3);
      assert.ok(Math.abs(dot(sub(p, o), f.n)) < 1e-6, 'in the face plane');
      assert.ok(Math.abs(-p[1] - front) < 1e-6, 'on the outer (front) surface');
    }
    // a drawer line runs across the front, level
    assert.ok(Math.abs(line[0][2] - line.at(-1)[2]) < 1e-6);
    assert.ok(Math.abs(line[0][0] - line.at(-1)[0]) > 10);
  }
});

test('changing the cabinet count changes its 3D drawer lines; doors run upright', () => {
  const five = faceOf(one('cabinet', { count: 5 }).faces, partNamed(one('cabinet', { count: 5 }).compiled, 'Cabinet front').id);
  assert.equal(five.scores.length, 4);
  const { compiled, faces } = one('cabinet', { style: 'doors', count: 2 });
  const doors = faceOf(faces, partNamed(compiled, 'Cabinet front').id);
  assert.equal(doors.scores.length, 1);
  const [a, b] = [doors.scores[0][0], doors.scores[0].at(-1)];
  assert.ok(Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[2] - b[2]) > 10, 'a door gap is upright');
  const plain = one('cabinet', { style: 'plain' });
  assert.ok(!(faceOf(plain.faces, partNamed(plain.compiled, 'Cabinet front').id).scores || []).length);
});

test('the piano keybed carries its key lines on its top layer', () => {
  const { compiled, faces } = one('piano');
  const layers = compiled.parts.filter((p) => /^Keybed layer/.test(p.name));
  assert.ok(layers.length >= 1);
  const top = layers.find((p) => p.scores.length);
  assert.equal(top.scores.length, 34, 'five octaves: 35 white keys, 34 lines');
  const f = faceOf(faces, top.id);
  assert.equal(f.scores.length, 34);
  const keybed = faces.filter((g) => layers.some((p) => p.id === g.part));
  const zTop = extent(keybed, [0, 0, 1]);
  for (const line of f.scores) for (const p of line) assert.ok(Math.abs(p[2] - zTop) < 1e-6, `key line on the keybed's top (${p[2]} vs ${zTop})`);
});

test('the loveseat seat and sideboard doors carry their lines', () => {
  const ls = one('loveseat');
  const seat = ls.compiled.parts.filter((p) => /^Seat/.test(p.name) && p.scores.length);
  assert.ok(seat.length, 'a seat part has the cushion line');
  const f = faceOf(ls.faces, seat[0].id);
  assert.equal(f.scores.length + (f.backScores || []).length, seat[0].scores.length);
  const sb = one('sideboard');
  const scored = sb.compiled.parts.filter((p) => p.scores.length);
  assert.ok(scored.length);
  for (const p of scored) {
    const g = faceOf(sb.faces, p.id);
    assert.equal((g.scores || []).length + (g.backScores || []).length, p.scores.length, p.name);
  }
});

test('every scored board part shows all its lines in 3D across the catalog', () => {
  for (const type of Object.keys(CATALOG)) {
    if (CATALOG[type].mat !== 'board') continue;
    const { compiled, faces } = one(type);
    for (const p of compiled.parts.filter((q) => q.scores.length)) {
      const g = faceOf(faces, p.id);
      if (!g) continue;
      assert.equal((g.scores || []).length + (g.backScores || []).length, p.scores.length, `${type}: ${p.name}`);
    }
  }
});

test('the Sketch view draws the cabinet drawer lines, and not from behind', () => {
  const { faces } = one('cabinet');
  const count = (svg) => (svg.match(/<path class="scores"[^>]*d="([^"]*)"/g) || []).join('').split('M').length - 1;
  const svg = renderScene(faces, { yaw: -32, pitch: 26 });
  assert.ok(svg.includes('class="scores"'), 'a score path');
  assert.equal(count(svg), 2, 'both drawer lines');
  const behind = renderScene(faces, { yaw: 180, pitch: 20 });
  assert.equal(count(behind), 0, 'the front is out of sight from behind');
});

test('the exploded view moves score lines with their part', () => {
  const kit = defaultKit();
  kit.items = [{ type: 'cabinet', params: { ...CATALOG.cabinet.defaults }, material: 'chip15', x: 10, y: 10, rot: 0 }];
  const compiled = compileKit(kit);
  const steps = buildSteps(kit, compiled);
  let seen = false;
  for (const s of steps) {
    for (const f of explodedFaces(kit, compiled, steps, s.n)) {
      if (!f.scores?.length) continue;
      seen = true;
      const d = sub(f.scores[0][0], f.source.scores[0][0]);
      assert.deepEqual(d.map((v) => +v.toFixed(6)), f.offset.map((v) => +v.toFixed(6)));
    }
  }
  assert.ok(seen, 'some step shows the scored front');
});
