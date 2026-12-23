// Audit 6: the newest work (piece builder, saving, room sizes, part codes).
// Each test is a problem found by using the app. Written before the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { normalizeKit, createKeeper } from '../src/app/kitio.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { ROOM_PRESETS, applyPreset, setScale } from '../src/roomsizes.js';
import { collisions, coveredOpenings, placementWarnings } from '../src/plan.js';
import { newCustomPiece, stickerShape, traceAlpha } from '../src/pieces/custom.js';
import { codeText } from '../src/codes.js';
import { buildSteps } from '../src/build/steps.js';

const room = (id) => normalizeKit(applyRoomType(normalizeKit(defaultKit()), id));
const wallPairs = (kit) => collisions(kit).filter((p) => p.every((i) => CATALOG[kit.items[i].type].placement === 'wall')).map((p) => p.map((i) => kit.items[i].type));

test('resizing a room to any standard size, or to 1:12, never pushes wall pieces onto each other or over a window', () => {
  for (const rt of ROOM_TYPES) {
    for (const [how, change] of [...ROOM_PRESETS.map((p) => [p.id, (k) => applyPreset(k, p.id)]), ['1:12', (k) => setScale(k, 12)]]) {
      const kit = room(rt.id);
      assert.deepEqual(wallPairs(kit), [], `${rt.id} starts clear`);
      change(kit);
      assert.deepEqual(wallPairs(kit), [], `${rt.id} to ${how}`);
      assert.deepEqual(coveredOpenings(kit), [], `${rt.id} to ${how}: windows stay clear`);
    }
  }
});

test('wall pieces that overlapped before a resize are left as they were put', () => {
  const kit = room('reading-nook');
  const frame = kit.items.find((it) => it.type === 'frame');
  kit.items.push(structuredClone(frame));
  const n = kit.items.length;
  applyPreset(kit, 'large');
  assert.equal(kit.items.length, n);
  assert.equal(wallPairs(kit).length, 1);
});

test('pieces that overlap or hang over a window are something to check, named', () => {
  const kit = room('reading-nook');
  assert.deepEqual(placementWarnings(kit), []);
  const chair = kit.items.find((it) => it.type === 'armchair');
  kit.items.push(structuredClone(chair));
  const [w, ...rest] = placementWarnings(kit);
  assert.equal(rest.length, 0);
  assert.equal(w.level, 'warn');
  assert.match(w.msg, /armchair/i);
  assert.match(w.msg, /overlap/);
  kit.items.pop();
  const o = kit.openings.find((q) => q.wall === 'back');
  const frame = kit.items.find((it) => it.type === 'frame');
  Object.assign(frame, { wall: 'back', pos: o.pos, elev: o.sill + o.height / 2 });
  assert.match(placementWarnings(kit)[0].msg, /hangs over a window/);
});

test("a standing cutout's back sticker is the mirror of its front, so it fits the back", () => {
  const n = 40, a = new Uint8Array(n * n); // an L: tall on the left, low on the right
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) a[y * n + x] = x < 12 || y > 28 ? 255 : 0;
  const cp = newCustomPiece('cutout', { trace: traceAlpha(a, n, n, { foot: true }), placement: 'floor', stand: 'up' });
  const p = { w: 30, d: 10 };
  const front = stickerShape(cp, 'front', p), back = stickerShape(cp, 'back', p);
  const key = (pts) => pts.map((q) => q.map((v) => v.toFixed(3)).join()).sort();
  assert.notDeepEqual(key(back.polys[0]), key(front.polys[0]));
  assert.deepEqual(key(back.polys[0]), key(front.polys[0].map(([x, y]) => [front.w - x, y])));
});

test('a number in a name ("Crate #2") is not taken for a part and turned into a code', () => {
  const kit = normalizeKit({ ...defaultKit(), customPieces: [newCustomPiece('block', { id: 'custom-crate', label: 'Crate #2' })] });
  kit.items = [{ type: 'custom-crate', params: {}, material: 'chip2', x: 60, y: 60, rot: 0 }];
  kit.lighting.leds[0].name = 'Lamp #3';
  kit.lighting.leds[0].pos = 0; // on the corner: a warning that names it
  const c = compileKit(kit);
  const text = [...c.groups.flatMap((g) => g.steps), ...buildSteps(kit, c).flatMap((s) => s.text)].filter((t) => /crate/i.test(t));
  assert.ok(text.length >= 2);
  for (const t of text) assert.match(t, /crate #2/i);
  assert.ok(text.some((t) => /panels [A-Z]+\d/.test(t)), 'its parts are still named by code');
  const warned = c.warnings.filter((w) => /Lamp/.test(w.msg));
  assert.ok(warned.length);
  for (const w of warned) assert.match(w.msg, /Lamp #3/);
});

test('codeText leaves a name with a number alone, but not a part whose number starts the same', () => {
  const compiled = { codes: new Map([[1, 'A1'], [12, 'B3']]), hashNames: ['Box #1'] };
  assert.equal(codeText('box #1: fold #1, then glue box #12', compiled), 'box #1: fold A1, then glue box B3');
});

test('the browser store: a kit that cannot be saved is said once, and pictures go before the design does', () => {
  const said = [];
  const real = globalThis.localStorage;
  let room = Infinity, held = null;
  globalThis.localStorage = { getItem: () => held, setItem: (k, v) => { if (v.length > room) throw new Error('full'); held = v; } };
  try {
    const keep = createKeeper((m) => said.push(m));
    const kit = { name: 'A', images: { 'img-a': { src: 'x'.repeat(500) } } };
    keep(kit);
    assert.deepEqual(said, []);
    room = 200; // no room for the picture
    kit.name = 'B';
    keep(kit); keep(kit);
    assert.equal(JSON.parse(held).name, 'B', 'a new name is still kept');
    assert.equal(said.length, 1);
    assert.match(said[0], /pictures/);
    room = 0; // no storage at all
    keep(kit); keep(kit);
    assert.equal(said.length, 2);
    assert.match(said[1], /isn't saving|can't save/);
    assert.match(said[1], /Export project/);
  } finally { if (real === undefined) delete globalThis.localStorage; else globalThis.localStorage = real; }
});
