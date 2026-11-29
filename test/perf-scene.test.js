// Edit-speed budgets for crowded rooms. Every edit recompiles the kit (which
// nests every material's parts onto sheets) and redraws the sketch view (which
// orders the furniture faces back to front). Both used to grow with the
// square of the room's size: ~200–330 ms per edit for 80 pieces. The budgets
// count work, which is deterministic, so they can gate merges where a timing
// would flake; and the answers must stay exactly what the plain versions give.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { SHELLS } from '../src/shells/index.js';
import { viewBasis, occlusionSort, sceneWork } from '../src/preview3d.js';
import { packBest, packWork } from '../src/nest.js';
import { effectiveSheet } from '../src/materials.js';

/** The default room at 1:12 with `n` pieces spread over the floor and 20 floor lamps. */
function crowdedKit(n = 80) {
  const k = defaultKit();
  k.scale = 12;
  const base = k.items;
  const cols = Math.ceil(Math.sqrt(n));
  k.items = Array.from({ length: n }, (_, i) => ({
    ...structuredClone(base[i % base.length]),
    x: 5 + (i % cols) * (280 / cols), y: 5 + Math.floor(i / cols) * (200 / cols),
  }));
  const lamp = k.lighting.leds.find((l) => l.mount === 'floor');
  k.lighting.leds = Array.from({ length: 20 }, (_, i) => ({ ...lamp, name: `Lamp ${i + 1}`, x: 10 + i * 13, y: 100 }));
  return k;
}

function allKits() {
  const kits = ROOM_TYPES.map((rt) => [rt.id, applyRoomType(defaultKit(), rt.id)]);
  for (const f of readdirSync(new URL('../kits/', import.meta.url)).filter((f) => f.endsWith('.kit.json'))) {
    const j = JSON.parse(readFileSync(new URL(`../kits/${f}`, import.meta.url), 'utf8'));
    kits.push([f, j.kit || j]);
  }
  for (const type of Object.keys(SHELLS)) kits.push([`shell ${type}`, { ...defaultKit(), shell: { type, gap: { w: 90, h: 230, d: 180 }, clearance: 2, params: {} } }]);
  kits.push(['crowded', crowdedKit(80)]);
  return kits;
}

// ------------------------------------------------- the plain occlusion sort
// The sketch view's sort as it was: every pair of faces, then an O(n²) pick.
// `work` counts the same steps sceneWork does: pairs looked at, segment tests,
// point-in-polygon edge visits and faces scanned while picking.
let work = 0;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    work++;
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segmentsCross(a, b, c, d) {
  work++;
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  const e = 1e-9;
  return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
}
function outlinesOverlap(A, B) {
  for (let i = 0; i < A.length; i++) {
    const a = A[i], b = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) if (segmentsCross(a, b, B[j], B[(j + 1) % B.length])) return true;
  }
  const centroid = (P) => P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length], [0, 0]);
  return pointInPoly(centroid(A), B) || pointInPoly(centroid(B), A) || A.some((p) => pointInPoly(p, B)) || B.some((p) => pointInPoly(p, A));
}
function compareDepth(A, B, cam) {
  const classify = (pts, F) => {
    const s = Math.sign(dot(F.n, cam));
    if (!s) return 'edge';
    let above = 0, below = 0;
    for (const p of pts) {
      const d = (dot(F.n, p) - F.d) * s;
      if (d > 1e-3) above++;
      else if (d < -1e-3) below++;
    }
    if (!above && !below) return 'coplanar';
    if (!above) return 'behind';
    if (!below) return 'front';
    return 'mixed';
  };
  const ab = classify(A.pts, B);
  if (ab === 'behind') return 1;
  if (ab === 'front') return -1;
  const ba = classify(B.pts, A);
  if (ba === 'front') return 1;
  if (ba === 'behind') return -1;
  return 0;
}
function plainSort(items, cam) {
  const n = items.length;
  const after = items.map(() => []);
  const indeg = new Array(n).fill(0);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    work++;
    const A = items[i], B = items[j];
    if (A.bb[2] <= B.bb[0] || B.bb[2] <= A.bb[0] || A.bb[3] <= B.bb[1] || B.bb[3] <= A.bb[1]) continue;
    if (!outlinesOverlap(A.outline, B.outline)) continue;
    const r = compareDepth(A, B, cam);
    if (r === 1) { after[i].push(j); indeg[j]++; } else if (r === -1) { after[j].push(i); indeg[i]++; }
  }
  const done = new Array(n).fill(false);
  const order = [];
  while (order.length < n) {
    let pick = -1;
    for (let i = 0; i < n; i++) { work++; if (!done[i] && indeg[i] === 0 && (pick < 0 || items[i].depth > items[pick].depth)) pick = i; }
    if (pick < 0) for (let i = 0; i < n; i++) { work++; if (!done[i] && (pick < 0 || items[i].depth > items[pick].depth)) pick = i; }
    done[pick] = true;
    order.push(items[pick]);
    for (const j of after[pick]) indeg[j]--;
  }
  return order;
}

/** The furniture faces renderScene occlusion-sorts, built the way it builds them. */
function furniture(faces, yaw, pitch) {
  const { cam, fwd, right, up } = viewBasis(yaw, pitch);
  const items = [];
  for (const face of faces) {
    if (face.layer < 2 || face.glow) continue;
    if (face.cull && dot(face.n, cam) <= 1e-6) continue;
    const c = face.polys[0].reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / face.polys[0].length);
    const outline = face.polys[0].map((p) => [dot(p, right), -dot(p, up)]);
    const bb = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of outline) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
    items.push({ face, depth: dot(c, fwd), outline, bb, pts: face.polys[0], n: face.n, d: dot(face.n, face.polys[0][0]) });
  }
  return { items, cam };
}

const VIEWS = [[-32, 26], [30, 24], [-80, 5], [0, 80], [55, 40]];

test('the sketch view draws every room\'s furniture faces in the same order as the plain occlusion sort', () => {
  let checked = 0;
  for (const [name, kit] of allKits()) {
    const { faces3d } = compileKit(kit);
    for (const [yaw, pitch] of VIEWS) {
      const { items, cam } = furniture(faces3d, yaw, pitch);
      const want = plainSort(items, cam).map((d) => items.indexOf(d));
      const got = occlusionSort(items, cam).map((d) => items.indexOf(d));
      assert.deepEqual(got, want, `${name} at yaw ${yaw}, pitch ${pitch}`);
      checked += items.length;
    }
  }
  assert.ok(checked > 5000, `checked ${checked} faces`);
});

test('perf budget: ordering a crowded room\'s faces takes under a fifth of the plain sort\'s work', () => {
  const { faces3d } = compileKit(crowdedKit(80));
  const { items, cam } = furniture(faces3d, -32, 26);
  assert.ok(items.length > 500, `${items.length} faces`);
  work = 0;
  plainSort(items, cam);
  sceneWork.steps = 0;
  occlusionSort(items, cam);
  // the plain sort does ~600k steps here
  assert.ok(sceneWork.steps > 0 && sceneWork.steps <= work * 0.2, `${sceneWork.steps} steps <= 20% of the plain sort's ${work} (${((100 * sceneWork.steps) / work).toFixed(1)}%)`);
});

// ------------------------------------------------------------------ nesting

const layout = (sheets) => sheets.map((s) => ({
  material: s.material.id, index: s.index, count: s.count, w: s.w, h: s.h,
  placements: s.placements.map((p) => ({ id: p.part.id, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot, angle: p.angle })),
}));

/** compileKit's sheets, packed afresh with packBest for every material. */
function plainSheets(c) {
  const out = [];
  for (const m of c.usedMats) {
    const [sw, sh] = effectiveSheet(m, c.machine);
    const packed = packBest(c.parts.filter((p) => p.material === m.id), sw, sh);
    packed.sheets.forEach((sheet, i) => out.push({ ...sheet, material: m, index: i + 1, count: packed.sheets.length }));
  }
  return out;
}

test('compileKit\'s cut sheets are exactly what packing every material afresh gives, compiled once or again', () => {
  for (const [name, kit] of allKits()) {
    const first = compileKit(kit);
    assert.deepEqual(layout(first.sheets), layout(plainSheets(first)), `${name}: first compile`);
    const again = compileKit(kit);
    assert.deepEqual(layout(again.sheets), layout(plainSheets(again)), `${name}: compiled again`);
    // the sheets hold this compile's parts, not the last one's
    const mine = new Set(again.parts);
    assert.ok(again.sheets.every((s) => s.placements.every((p) => mine.has(p.part))), `${name}: placements point at this compile's parts`);
  }
});

test('perf budget: moving a piece in a crowded room nests nothing again', () => {
  const kit = crowdedKit(80);
  compileKit(kit);
  packWork.runs = 0;
  kit.items[3].x += 7; // a move: every part keeps its size
  const moved = compileKit(kit);
  assert.equal(packWork.runs, 0, 'no material was packed again');
  assert.deepEqual(layout(moved.sheets), layout(plainSheets(moved)));
  // resizing one piece repacks only its own material
  packWork.runs = 0;
  kit.items[0].params = { ...kit.items[0].params, w: kit.items[0].params.w + 5 };
  const resized = compileKit(kit);
  const repacked = packWork.runs;
  assert.ok(repacked > 0, 'the resized material was packed again');
  packWork.runs = 0;
  plainSheets(resized);
  assert.ok(repacked < packWork.runs, `${repacked} packs < ${packWork.runs} for every material`);
  assert.deepEqual(layout(resized.sheets), layout(plainSheets(resized)));
});
