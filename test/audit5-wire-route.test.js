// Audit 5: wire routes. The router only tried two L-shaped paths, so adding a
// second window to the reading nook (the Window button) made L1's wire
// "cross a window or door on the outside" although a path round the window
// was free. Written before the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKit } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { spaceWindows } from '../src/plan.js';
import { routeWire, netPoint, netFaces } from '../src/lighting.js';

const CROSS = /wire would cross a window or door/;
const addWindow = (kit, wall = 'back') => {
  kit.openings.push({ wall, kind: 'window', pos: 50, sill: 90, width: 60, height: 90, trim: true });
  spaceWindows(kit, wall); // what the Window button does
  return kit;
};
const hits = (pts, o) => pts.slice(1).some((p, i) => {
  const a = pts[i];
  return Math.max(a[0], p[0]) > o.x0 && Math.min(a[0], p[0]) < o.x1 && Math.max(a[1], p[1]) > o.y0 && Math.min(a[1], p[1]) < o.y1;
});
const onNet = (pts, faces) => pts.slice(1).every((p, i) => {
  const a = pts[i];
  for (let k = 0; k <= 20; k++) {
    const q = [a[0] + ((p[0] - a[0]) * k) / 20, a[1] + ((p[1] - a[1]) * k) / 20];
    if (!faces.some((f) => q[0] >= f.x0 - 1e-6 && q[0] <= f.x1 + 1e-6 && q[1] >= f.y0 - 1e-6 && q[1] <= f.y1 + 1e-6)) return false;
  }
  return true;
});

test('the reading nook with a window added from the Window button wires every light round the windows', () => {
  const r = compileKit(addWindow(defaultKit()));
  assert.deepEqual(r.warnings.filter((w) => CROSS.test(w.msg)).map((w) => w.msg), []);
});

test('a route goes round a window that blocks both L-shaped paths, axis aligned and on the net', () => {
  const dims = { W: 100, D: 60, H: 80 };
  // a light low on the back wall, the power box high up, and a window across the way
  const a = { face: 'back', p: netPoint('back', 20, 10, dims) };
  const b = { face: 'back', p: netPoint('back', 80, 70, dims) };
  const win = [{ x0: -61, y0: 30, x1: 161, y1: 50 }]; // a band right round the room: no way past
  const { points, crossesOpening } = routeWire(a, b, dims, win);
  assert.equal(crossesOpening, true, 'nothing gets past a band right round the room, so it says so');
  const narrow = [{ x0: 15, y0: 30, x1: 85, y1: 50 }];
  const r = routeWire(a, b, dims, narrow);
  assert.equal(r.crossesOpening, false, 'a path round the end of the window is found');
  assert.ok(!hits(r.points, narrow[0]), 'and it does not cross the window');
  for (let i = 1; i < r.points.length; i++) assert.ok(r.points[i][0] === r.points[i - 1][0] || r.points[i][1] === r.points[i - 1][1], 'axis aligned');
  assert.ok(onNet(r.points, netFaces(dims, false)), 'stays on the walls');
  assert.deepEqual(r.points[0], a.p); assert.deepEqual(r.points.at(-1), b.p);
  assert.ok(points.length >= 2);
});

test('a route from a side wall to the back goes round windows on both, staying on the walls', () => {
  const dims = { W: 120, D: 80, H: 90 };
  const a = { face: 'left', p: netPoint('left', 40, 20, dims) };
  const b = { face: 'back', p: netPoint('back', 100, 80, dims) };
  const wins = [{ x0: -60, y0: 30, x1: -20, y1: 60 }, { x0: 20, y0: 30, x1: 110, y1: 60 }];
  const r = routeWire(a, b, dims, wins);
  assert.equal(r.crossesOpening, false);
  for (const w of wins) assert.ok(!hits(r.points, w));
  assert.ok(onNet(r.points, netFaces(dims, false)));
});

test('every room type with a window added on the back wall still wires its lights clear of the windows where there is wall to spare', () => {
  for (const rt of ROOM_TYPES) {
    const kit = applyRoomType(defaultKit(), rt.id);
    const before = compileKit(kit).warnings.filter((w) => CROSS.test(w.msg)).length;
    assert.equal(before, 0, `${rt.id} ships with no crossing wires`);
    addWindow(kit, 'back');
    const ws = compileKit(kit).warnings.map((w) => w.msg);
    // a light the new window landed on has its own warning, and no clear way out
    const inside = new Set(ws.map((m) => m.match(/^(L\d+)\b.* sits inside a window/)?.[1]).filter(Boolean));
    const after = ws.filter((m) => CROSS.test(m) && !inside.has(m.match(/^(L\d+)/)[1]));
    assert.deepEqual(after, [], `${rt.id} with another back window`);
  }
});

test('a detour keeps a few millimetres clear of the window it goes round', () => {
  const dims = { W: 100, D: 60, H: 80 };
  const a = { face: 'back', p: netPoint('back', 20, 10, dims) };
  const b = { face: 'back', p: netPoint('back', 80, 70, dims) };
  const w = { x0: 15, y0: 30, x1: 85, y1: 50 };
  const grown = { x0: w.x0 - 2.9, y0: w.y0 - 2.9, x1: w.x1 + 2.9, y1: w.y1 + 2.9 };
  const r = routeWire(a, b, dims, [w]);
  assert.equal(r.crossesOpening, false);
  assert.ok(!hits(r.points, grown), `the route keeps 3 mm off the window: ${JSON.stringify(r.points)}`);
});
