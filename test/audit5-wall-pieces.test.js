// Audit 5: wall pieces. A new wall piece used to land at the back wall's
// centre, 150 cm up, every time: on top of the reading nook's window and on
// top of the last wall piece added, with "All good" showing. Nothing checked
// wall pieces against each other or against windows and doors. Duplicating
// a piece put the copy 10 cm along, overlapping the original. Written before
// the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, defaultMaterialFor } from '../src/catalog.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { collisions, coveredOpenings, wallSpan, placeNewItem, duplicateItem, footprint, addWindow } from '../src/plan.js';

const newItem = (kit, type) => ({ type, params: { ...CATALOG[type].defaults }, material: defaultMaterialFor(CATALOG[type], kit.materials) });
const meet = (a, b) => a.wall === b.wall && a.u0 < b.u1 - 1e-6 && b.u0 < a.u1 - 1e-6 && a.v0 < b.v1 - 1e-6 && b.v0 < a.v1 - 1e-6;
const openingSpan = (o) => ({ wall: o.wall, u0: o.pos - o.width / 2, u1: o.pos + o.width / 2, v0: o.sill ?? 0, v1: (o.sill ?? 0) + o.height });

test('wallSpan: a wall piece covers its width along the wall and its height round its centre', () => {
  const s = wallSpan({ type: 'frame', params: { w: 40, h: 50, border: 5 }, wall: 'left', pos: 100, elev: 150 });
  assert.deepEqual(s, { wall: 'left', u0: 80, u1: 120, v0: 125, v1: 175 });
  assert.equal(wallSpan({ type: 'sofa', params: {}, x: 0, y: 0 }), null, 'floor pieces have no wall span');
});

test('two wall pieces on the same spot overlap; on different walls they do not', () => {
  const kit = defaultKit();
  const frame = kit.items.findIndex((it) => it.type === 'frame');
  kit.items.push({ ...structuredClone(kit.items[frame]) });
  assert.ok(collisions(kit).some(([a, b]) => a === frame && b === kit.items.length - 1), 'the copy on top of the frame overlaps it');
  kit.items[kit.items.length - 1].wall = 'left';
  assert.ok(!collisions(kit).some((pair) => pair.includes(kit.items.length - 1)), 'on the left wall it is clear');
});

test('a wall piece over a window or door is flagged; curtains are meant to hang over one', () => {
  const kit = defaultKit();
  const win = kit.openings.findIndex((o) => o.wall === 'back');
  const o = kit.openings[win];
  kit.items.push({ ...newItem(kit, 'tv'), wall: 'back', pos: o.pos, elev: o.sill + o.height / 2 });
  assert.deepEqual(coveredOpenings(kit), [[kit.items.length - 1, win]]);
  kit.items[kit.items.length - 1] = { ...newItem(kit, 'curtains'), wall: 'back', pos: o.pos, elev: o.sill + o.height / 2 };
  assert.deepEqual(coveredOpenings(kit), [], 'curtains over the window are fine');
});

test('every new wall piece lands on a clear bit of wall: off windows, doors, lights and other wall pieces', () => {
  const kit = defaultKit();
  const lightSpans = kit.lighting.leds.filter((l) => l.mount === 'wall').map((l) => ({ wall: l.wall, u0: l.pos - 6, u1: l.pos + 6, v0: l.elev - 6, v1: l.elev + 6 }));
  for (const type of ['wallshelf', 'frame', 'tv', 'mirror', 'poster', 'uppercabinet', 'wallclock']) {
    const item = placeNewItem(kit, newItem(kit, type));
    const s = wallSpan(item);
    assert.ok(s, `${type} is on a wall`);
    const len = s.wall === 'back' ? kit.room.width : kit.room.depth;
    assert.ok(s.u0 >= 0 && s.u1 <= len && s.v0 >= 0 && s.v1 <= kit.room.height, `${type} is inside its wall`);
    for (const o of kit.openings) assert.ok(!meet(s, openingSpan(o)), `${type} is clear of the ${o.wall} ${o.kind}`);
    for (const l of lightSpans) assert.ok(!meet(s, l), `${type} is clear of the wall light`);
    for (const other of kit.items) if (wallSpan(other)) assert.ok(!meet(s, wallSpan(other)), `${type} is clear of the ${other.type}`);
    kit.items.push(item);
  }
  assert.deepEqual(collisions(kit).filter((pair) => pair.some((i) => wallSpan(kit.items[i]))), []);
  assert.deepEqual(coveredOpenings(kit), []);
});

test('a new wall piece sits near eye level when the wall has room', () => {
  const kit = defaultKit();
  const item = placeNewItem(kit, newItem(kit, 'frame'));
  assert.ok(Math.abs(item.elev - 150) <= 40, `the frame hangs near 150 cm, not at ${item.elev}`);
});

test('a duplicate lands beside the original, not on top of it', () => {
  const kit = defaultKit();
  for (const type of ['frame', 'nightstand']) {
    const i = kit.items.findIndex((it) => it.type === type);
    const j = duplicateItem(kit, i);
    assert.equal(j, i + 1);
    assert.equal(kit.items[j].type, type);
    assert.ok(!collisions(kit).some((pair) => pair.includes(j)), `the ${type} copy overlaps nothing`);
    assert.deepEqual(coveredOpenings(kit), [], `the ${type} copy covers no window`);
    if (footprint(kit.items[j])) {
      const f = footprint(kit.items[j]);
      assert.ok(f.x0 >= 0 && f.y0 >= 0 && f.x1 <= kit.room.width && f.y1 <= kit.room.depth, 'inside the room');
    }
  }
});

test('the shipped room types hang no wall piece over a window, door or another wall piece', () => {
  for (const r of ROOM_TYPES) {
    const kit = applyRoomType(defaultKit(), r.id);
    const wallPairs = collisions(kit).filter((pair) => pair.some((i) => wallSpan(kit.items[i])));
    assert.deepEqual(wallPairs.map((p) => p.map((i) => kit.items[i].type)), [], `${r.id}: wall pieces overlap`);
    assert.deepEqual(coveredOpenings(kit).map(([i, o]) => [kit.items[i].type, kit.openings[o].kind]), [], `${r.id}: a wall piece covers an opening`);
  }
});

const newWindow = () => ({ wall: 'back', kind: 'window', pos: 50, sill: 90, width: 60, height: 90, trim: true });
const clashesForWindows = (kit) => {
  const things = [
    ...kit.items.filter((it) => !CATALOG[it.type].tags?.includes('window')).map(wallSpan).filter(Boolean),
    ...kit.lighting.leds.filter((l) => l.mount === 'wall').map((l) => ({ wall: l.wall, u0: l.pos - 6, u1: l.pos + 6, v0: l.elev - 6, v1: l.elev + 6 })),
  ];
  return kit.openings.flatMap((o, i) => things.filter((t) => meet(openingSpan(o), t)).map(() => i));
};

test('the Window button never puts a window over a wall piece or a wall light', () => {
  for (const r of ROOM_TYPES) {
    const kit = applyRoomType(defaultKit(), r.id);
    assert.deepEqual(clashesForWindows(kit), [], `${r.id} ships clear`);
    for (let n = 0; n < 2; n++) {
      addWindow(kit, newWindow());
      assert.deepEqual(clashesForWindows(kit), [], `${r.id}: window ${n + 1} added`);
      const o = kit.openings.at(-1);
      const len = o.wall === 'back' ? kit.room.width : kit.room.depth;
      assert.ok(o.pos - o.width / 2 >= 0 && o.pos + o.width / 2 <= len && o.sill >= 0 && o.sill + o.height <= kit.room.height, `${r.id}: window ${n + 1} is inside its wall`);
      for (const other of kit.openings.slice(0, -1)) assert.ok(!meet(openingSpan(o), openingSpan(other)), `${r.id}: window ${n + 1} is clear of the other openings`);
    }
  }
});

test('the Window button still spaces the windows evenly where that leaves everything clear', () => {
  const kit = defaultKit();
  kit.items = kit.items.filter((it) => !wallSpan(it));
  kit.lighting.leds = kit.lighting.leds.filter((l) => l.mount !== 'wall');
  assert.deepEqual(addWindow(kit, newWindow()), { spread: true });
  const back = kit.openings.filter((o) => o.wall === 'back').map((o) => o.pos).sort((a, b) => a - b);
  assert.deepEqual(back, [1, 2].map((k) => Math.round((k * kit.room.width) / 3)), 'a third and two thirds along');
});
