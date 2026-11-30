// The Sketch view (the default 3D view) draws boards as boards: every solid
// face is extruded by its material thickness along -n, like the Realistic 3D
// view, so laminated blocks read as one solid and panels seen edge-on keep
// their width. Surfaces (a lamp table's round cloth) lie on top of the piece.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { renderScene, viewBasis } from '../src/preview3d.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Every path's subpaths, as [[x, y]…][], in drawing order. */
function paths(svg) {
  return [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1].split('Z').filter(Boolean)
    .map((s) => s.replace(/^M/, '').split('L').map((pt) => pt.trim().split(/\s+/).map(Number))));
}
function inside([x, y], poly) {
  let inn = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
  }
  return inn;
}
const proj = (view) => { const { right, up } = viewBasis(view.yaw, view.pitch); return (p) => [dot(p, right), -dot(p, up)]; };
const samePoly = (a, b) => a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) < 0.011 && Math.abs(p[1] - b[i][1]) < 0.011);

function piece(type, material = 'chip2', params = {}) {
  const kit = defaultKit();
  kit.scale = 24;
  kit.lighting.enabled = false;
  kit.items = [{ type, params, material, x: 100, y: 60, rot: 0 }];
  const c = compileKit(kit);
  return { c, faces: c.faces3d.filter((f) => f.item === 0) };
}

test('a panel with thickness t is drawn as a board: its back face sits t behind it along -n, with edge strips', () => {
  const t = 3;
  const face = { layer: 2, color: '#c8a070', opacity: 1, cull: false, glow: false, item: 0, thickness: t, n: [0, 0, 1], polys: [[[0, 0, 10], [40, 0, 10], [40, 30, 10], [0, 30, 10]]] };
  // seen from below, only the back of the board shows: the polygon moved t down
  const below = { yaw: -32, pitch: -30 };
  const back = face.polys[0].map((p) => [p[0], p[1], p[2] - t]).map(proj(below));
  const drawn = paths(renderScene([face], below)).flat();
  assert.ok(drawn.some((p) => samePoly(p, back)), 'the back face, t behind the front along -n');
  assert.ok(!drawn.some((p) => samePoly(p, face.polys[0].map(proj(below)))), 'the front face faces away: hidden');
  // seen from above: the front face, plus the two edge strips facing the camera
  const above = { yaw: -32, pitch: 26 };
  const top = paths(renderScene([face], above)).flat();
  assert.ok(top.some((p) => samePoly(p, face.polys[0].map(proj(above)))), 'the front face');
  assert.equal(top.length, 3, 'front face + two edge strips');
  const strips = top.filter((p) => !samePoly(p, face.polys[0].map(proj(above))));
  for (const s of strips) assert.equal(s.length, 4, 'an edge strip is a quad');
});

test('an armchair\'s laminated arm reads as one solid block: its front has no gaps between the layers', () => {
  const { c, faces } = piece('armchair');
  const armParts = new Set(c.parts.filter((p) => /^Left arm layer/.test(p.name)).map((p) => p.id));
  assert.ok(armParts.size >= 2, `${armParts.size} arm layers`);
  const arm = faces.filter((f) => armParts.has(f.part));
  // the block the layers make, from every layer's front and back
  const pts = arm.flatMap((f) => f.polys[0].flatMap((p) => [p, p.map((v, i) => v - f.n[i] * f.thickness)]));
  const lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])));
  for (const view of [{ yaw: 0, pitch: 8 }, { yaw: -32, pitch: 26 }, { yaw: 30, pitch: 20 }]) {
    const svg = renderScene(arm, view);
    const polys = paths(svg).flat();
    assert.ok(polys.length > 1, `edge strips are drawn (${polys.length} polygons for ${arm.length} layers)`);
    // points across the block's front face (and its top), just inside its edges
    const P = proj(view);
    const missing = [];
    for (let a = 0.05; a < 1; a += 0.1) for (let b = 0.05; b < 1; b += 0.1) {
      const x = lo[0] + a * (hi[0] - lo[0]);
      for (const q of [[x, lo[1], lo[2] + b * (hi[2] - lo[2])], [x, lo[1] + b * (hi[1] - lo[1]), hi[2]]]) {
        if (!polys.some((poly) => inside(P(q), poly))) missing.push(q.map((v) => v.toFixed(1)).join(','));
      }
    }
    assert.deepEqual(missing, [], `no daylight through the arm at ${JSON.stringify(view)}`);
  }
});

test('every solid face of an armchair gets edge strips a shade darker than its face', () => {
  const { faces } = piece('armchair');
  const svg = renderScene(faces);
  const fills = [...svg.matchAll(/fill="rgb\((\d+),(\d+),(\d+)\)"/g)].map((m) => m[1] * 1 + m[2] * 1 + m[3] * 1);
  assert.ok(new Set(fills).size >= 3, 'faces, and darker strips');
  assert.ok(paths(svg).length >= 2 * faces.length, `${paths(svg).length} paths for ${faces.length} faces`);
});

test('the lamp table\'s round top is drawn on top of its square top', () => {
  const { c, faces } = piece('lamptable');
  const round = faces.find((f) => f.part === c.parts.find((p) => p.name === 'Round top').id);
  // the round top lies on the square top (touching it, or resting a sheet's thickness above it)
  const z = (f) => f.polys[0][0][2];
  const square = faces.filter((f) => f !== round && f.part !== round.part && f.n[2] > 0.99 && z(f) <= z(round) + 1e-6 && z(round) - z(f) < 2)
    .sort((a, b) => z(b) - z(a))[0];
  assert.ok(round && square, 'both tops');
  for (const view of [{ yaw: -32, pitch: 26 }, { yaw: 30, pitch: 50 }, { yaw: -80, pitch: 10 }]) {
    const P = proj(view);
    const drawn = paths(renderScene(faces, view)).map((ps) => ps[0]);
    const r = drawn.findIndex((p) => samePoly(p, round.polys[0].map(P)));
    const s = drawn.findIndex((p) => samePoly(p, square.polys[0].map(P)));
    assert.ok(r >= 0 && s >= 0, `both drawn at ${JSON.stringify(view)}`);
    assert.ok(r > s, `round top after the square top at ${JSON.stringify(view)}`);
  }
});

test('surfaces and lights stay flat; walls are not extruded in the sketch', () => {
  // (a lamp's card shade is a cut part like any board, so it isn't one of these)
  const faces = compileKit(defaultKit()).faces3d.filter((f) => !f.lit);
  const svg = renderScene(faces);
  const untagged = (svg.match(/<path(?! class="scores")(?![^>]*data-item)[^>]*>/g) || []).length; // score lines aside
  // the shell, overlays and lights draw one path per face as before (halos only at night)
  assert.equal(untagged, faces.filter((f) => f.item == null && !(f.cull && dot(f.n, viewBasis().cam) <= 1e-6)).length);
});

test('perf budget: drawing a crowded room\'s boards stays within its work budget', async () => {
  const { sceneWork } = await import('../src/preview3d.js');
  const k = defaultKit();
  k.scale = 12;
  const base = k.items, cols = 9;
  k.items = Array.from({ length: 80 }, (_, i) => ({ ...structuredClone(base[i % base.length]), x: 5 + (i % cols) * (280 / cols), y: 5 + Math.floor(i / cols) * (200 / cols) }));
  const faces = compileKit(k).faces3d;
  sceneWork.steps = 0;
  const svg = renderScene(faces);
  // drawing every board polygon by polygon took ~5.5M steps and ~450 ms;
  // board by board it is ~1.6M (pairs, plane tests, overlap tests, heap steps)
  assert.ok(sceneWork.steps > 0 && sceneWork.steps <= 2.2e6, `${sceneWork.steps} steps`);
  assert.ok((svg.match(/<path/g) || []).length < 4500, 'hidden edge strips are left out');
});

test('score lines (the cabinet\'s drawer lines) are drawn once per face, not again for its edge strips', () => {
  for (const type of ['cabinet', 'piano']) {
    const { faces } = piece(type);
    for (const view of [{ yaw: -32, pitch: 26 }, { yaw: 30, pitch: 24 }, { yaw: 150, pitch: 30 }]) {
      const { cam } = viewBasis(view.yaw, view.pitch);
      const scored = faces.filter((f) => {
        const s = dot(f.n, cam);
        return (s > 1e-6 ? f.scores : s < -1e-6 ? f.backScores : null)?.length;
      });
      const lines = [...renderScene(faces, view).matchAll(/<path class="scores"[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
      if (type === 'cabinet' && view.yaw === -32) assert.ok(scored.length > 0, 'the cabinet front has drawer lines');
      assert.equal(new Set(lines).size, lines.length, `${type} at ${JSON.stringify(view)}: no line drawn twice`);
      assert.equal(lines.length, scored.length, `${type} at ${JSON.stringify(view)}: one path per scored face`);
    }
  }
});
