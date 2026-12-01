// Rooms always have a top, and room boxes come in the standard sizes real
// DIY miniature kits are sold at (Rolife and similar), resizable within reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKit, CATALOG } from '../src/catalog.js';
import { compileKit, DEFAULT_GAP } from '../src/kit.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { ROOM_PRESETS, SIZE_LIMITS, finishedSize, roomForSize, roomLimits, currentPreset, applyPreset, resizeRoom } from '../src/roomsizes.js';
import { planSVG } from '../src/planview.js';
import { refitContents } from '../src/shells/refit.js';
import { setGableRoof } from '../src/ui/t2.js';
import { shellSize } from '../src/shells/index.js';

const roomParts = (c) => c.parts.filter((p) => p.group === 'Room box').map((p) => p.name);
const topFaces = (c) => c.faces3d.filter((f) => f.item == null && f.layer === 0 && f.n?.[2] < -0.5); // the ceiling, facing down into the room

test('every room type has a ceiling: cut, drawn in 3D and said in the plan', () => {
  for (const rt of ROOM_TYPES) {
    const kit = applyRoomType(defaultKit(), rt.id);
    const c = compileKit(kit);
    assert.ok(c.ceiling, rt.id);
    assert.ok(roomParts(c).includes('Ceiling'), `${rt.id}: the ceiling is cut`);
    assert.ok(topFaces(c).length >= 1, `${rt.id}: and drawn`);
    assert.match(planSVG(kit), /data-top="ceiling"/, `${rt.id}: the plan says so`);
  }
});

test('a room box always has a top: a kit that turns the ceiling off still gets one', () => {
  for (const material of ['chip2', 'card110']) {
    const kit = defaultKit();
    kit.room.material = material;
    kit.room.ceiling = false;
    const c = compileKit(kit);
    assert.ok(c.ceiling, material);
    assert.ok(roomParts(c).includes('Ceiling'), `${material}: the ceiling is cut`);
  }
});

test('under a gable roof the room may stay open up to the roof; the roof is then its top', () => {
  const kit = defaultKit();
  setGableRoof(kit.room, true);
  kit.room.ceiling = false;
  const c = compileKit(kit);
  assert.equal(c.ceiling, false);
  assert.ok(c.parts.some((p) => p.group === 'Roof'), 'the roof is cut');
  assert.match(planSVG(kit), /data-top="roof"/);
  // a card room box has no roof (roofs are cut from board), so it keeps its ceiling
  kit.room.material = 'card110';
  assert.ok(compileKit(kit).ceiling);
  // taking the roof off brings the ceiling back
  kit.room.material = 'chip2';
  setGableRoof(kit.room, false);
  assert.equal(kit.room.ceiling, true);
});

test('presets are the finished sizes of real kits, and a preset gives exactly that box', () => {
  const ids = ROOM_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ['compact', 'standard', 'large', 'shop', 'loft', 'nook']);
  for (const p of ROOM_PRESETS) {
    assert.match(p.like, /Rolife/, `${p.id} names the kit it is sized after`);
    for (const k of ['w', 'd', 'h']) assert.ok(p[k] >= SIZE_LIMITS[k][0] && p[k] <= SIZE_LIMITS[k][1], `${p.id} ${k} is inside the resize limits`);
    for (const scale of [12, 24]) {
      const kit = { ...defaultKit(), scale };
      kit.room = { ...kit.room, ...roomForSize(kit, p) };
      const got = finishedSize(kit);
      for (const k of ['w', 'd', 'h']) assert.ok(Math.abs(got[k] - p[k]) < 0.1, `${p.id} 1:${scale} ${k}: ${got[k]} vs ${p[k]}`);
      assert.equal(currentPreset(kit)?.id, p.id);
    }
  }
});

test('the finished box counts the walls, floor and ceiling it is cut from', () => {
  const kit = { ...defaultKit(), scale: 10 };
  kit.room = { ...kit.room, width: 200, depth: 150, height: 180, material: 'chip2' };
  assert.deepEqual(finishedSize(kit), { w: 204, d: 152, h: 184 });
  const c = compileKit(kit);
  assert.deepEqual([c.dims.W, c.dims.D, c.dims.H].map((v) => Math.round(v * 10) / 10), [204, 152, 184], 'as compileKit builds it');
});

test('room types build a standard size box at 1:24, Rolife’s scale and the default', () => {
  assert.equal(defaultKit().scale, 24);
  assert.equal(currentPreset(defaultKit())?.id, 'standard');
  for (const rt of ROOM_TYPES) {
    const kit = applyRoomType(defaultKit(), rt.id);
    assert.equal(currentPreset(kit)?.id, rt.size, rt.id);
    const { w, d, h } = finishedSize(kit);
    assert.ok(w >= 150 && d >= 145 && h >= 145, `${rt.id}: ${w} × ${d} × ${h} mm is kit-sized, not the old ~13 × 9 × 11 cm`);
  }
});

test('resizing is held to sensible limits at every scale', () => {
  for (const scale of [6, 12, 24, 48, 87]) {
    const kit = { ...defaultKit(), scale };
    const lim = roomLimits(kit);
    for (const k of ['width', 'depth', 'height']) {
      assert.ok(lim[k][0] >= 20 && lim[k][1] <= 1000 && lim[k][0] < lim[k][1], `1:${scale} ${k} ${lim[k]}`);
    }
    if (scale <= 24) {
      const lo = finishedSize({ ...kit, room: { ...kit.room, width: lim.width[0], depth: lim.depth[0], height: lim.height[0] } });
      const hi = finishedSize({ ...kit, room: { ...kit.room, width: lim.width[1], depth: lim.depth[1], height: lim.height[1] } });
      assert.ok(lo.w >= SIZE_LIMITS.w[0] - 0.01 && hi.w <= SIZE_LIMITS.w[1] + 0.01, `1:${scale}: ${lo.w}–${hi.w} mm wide`);
      assert.ok(lo.h >= SIZE_LIMITS.h[0] - 0.01 && hi.h <= SIZE_LIMITS.h[1] + 0.01, `1:${scale}: ${lo.h}–${hi.h} mm tall`);
    }
  }
});

test('picking a preset brings the room’s contents along, and a taller room leaves wall things at their height', () => {
  const kit = defaultKit();
  const before = structuredClone(kit);
  applyPreset(kit, 'loft');
  assert.equal(currentPreset(kit)?.id, 'loft');
  const arch = (k) => k.openings.find((o) => o.kind === 'arch');
  assert.equal(arch(kit).sill, arch(before).sill, 'the window stays at its height from the floor');
  for (const it of kit.items) {
    const def = CATALOG[it.type];
    if (def.placement === 'floor') assert.ok(it.x >= 0 && it.y >= 0 && it.x <= kit.room.width && it.y <= kit.room.depth, it.type);
  }
  // and back down: everything still fits, nothing is lost
  const r = applyPreset(kit, 'large');
  assert.deepEqual(r.removed, []);
  assert.equal(kit.items.length, before.items.length);
  // a much smaller box: what can't fit is taken out and named
  const tiny = resizeRoom(kit, roomForSize(kit, { w: 80, d: 60, h: 80 }));
  assert.ok(tiny.removed.length > 0);
});

test('curtains follow their window when the room is resized', () => {
  const kit = applyRoomType(defaultKit(), 'bedroom');
  const curtains = kit.items.find((it) => it.type === 'curtains');
  const win = kit.openings.find((o) => o.wall === curtains.wall && o.kind === 'window');
  const dp = curtains.pos - win.pos, de = curtains.elev - win.sill;
  const from = { width: kit.room.width, depth: kit.room.depth, height: kit.room.height };
  const r = refitContents(kit, from, { width: from.width + 60, depth: from.depth, height: from.height - 30 });
  assert.ok(!r.removed.includes('curtains'), r.removed.join(', '));
  assert.ok(Math.abs(curtains.pos - win.pos - dp) < 0.2 && Math.abs(curtains.elev - win.sill - de) < 0.2, 'still over the window');
});

test('a table lamp’s shade stands on its table at any scale', () => {
  for (const scale of [12, 24]) {
    const kit = { ...applyRoomType(defaultKit(), 'music-room'), scale };
    const li = kit.lighting.leds.findIndex((l) => l.name === 'Table lamp');
    const ti = kit.items.findIndex((it) => it.type === 'lamptable');
    const c = compileKit(kit);
    const top = Math.max(...c.faces3d.filter((f) => f.item === ti).flatMap((f) => f.polys.flat().map((q) => q[2])));
    const shade = c.parts.find((p) => p.group === 'Lighting' && p.name.startsWith(`L${li + 1} `) && /shade/i.test(p.name));
    const z = Math.min(...c.faces3d.filter((f) => f.part === shade.id && !f.glow).flatMap((f) => f.polys.flat().map((q) => q[2])));
    assert.ok(Math.abs(z - top) < 0.6, `1:${scale}: shade at ${z.toFixed(2)}, table top at ${top.toFixed(2)}`);
  }
});

test('a new book nook is a standard book nook size', () => {
  const { W, H, D } = shellSize({ gap: DEFAULT_GAP, clearance: 2 });
  const nook = ROOM_PRESETS.find((p) => p.id === 'nook');
  assert.ok(Math.abs(W - nook.w) <= 5 && Math.abs(D - nook.d) <= 5 && Math.abs(H - nook.h) <= 15, `${W} × ${D} × ${H}`);
});

test('a room type is laid out at 1:24, the scale its standard size is for, whatever the kit had', () => {
  const kit = applyRoomType({ ...defaultKit(), scale: 12 }, 'bedroom');
  assert.equal(kit.scale, 24);
  assert.equal(currentPreset(kit)?.id, 'standard');
});

test('a room open up to its gable roof has no ceiling board in its finished height', () => {
  const kit = defaultKit();
  kit.room = { ...kit.room, roof: { type: 'gable', pitch: 40 }, ceiling: false };
  applyPreset(kit, 'standard');
  const c = compileKit(kit);
  assert.ok(Math.abs(c.dims.H - 180) < 0.1, `box ${c.dims.H} mm tall`);
  assert.equal(currentPreset(kit)?.id, 'standard');
});

test('an invalid or missing scale falls back to the default scale', async () => {
  const { sanitizeKit } = await import('../src/kit.js');
  assert.equal(sanitizeKit({ ...defaultKit(), scale: 30 }).scale, defaultKit().scale);
});

test('picking a larger scale keeps a standard size box to that kit size, so it still cuts', async () => {
  const { setScale } = await import('../src/roomsizes.js');
  const kit = defaultKit();
  const items = kit.items.length;
  const r = setScale(kit, 12);
  assert.equal(kit.scale, 12);
  assert.equal(currentPreset(kit)?.id, 'standard', 'still the standard box, now at 1:12');
  assert.equal(r.kept, 'standard');
  assert.ok(r.removed.length >= items - kit.items.length, 'whatever no longer fits is named');
  assert.ok(!compileKit(kit).warnings.some((w) => w.level === 'error' && /larger than/.test(w.msg)), 'every part fits its sheet');
  // back to 1:24: the box still fits the limits, so the room is left as it is
  const room = { ...kit.room };
  assert.equal(setScale(kit, 24).kept, null);
  assert.deepEqual({ ...kit.room }, room);
});

test('a custom room too big for the limits at a new scale is brought down to the largest box', async () => {
  const { setScale } = await import('../src/roomsizes.js');
  const kit = defaultKit();
  Object.assign(kit.room, roomForSize(kit, { w: 280, d: 200, h: 200 }));
  setScale(kit, 12);
  const f = finishedSize(kit);
  for (const k of ['w', 'd', 'h']) assert.ok(f[k] <= SIZE_LIMITS[k][1] + 0.1, `${k} ${f[k]}`);
  // a smaller scale only makes the box smaller: nothing changes but the scale
  const k2 = defaultKit();
  const room = { ...k2.room };
  setScale(k2, 48);
  assert.deepEqual({ ...k2.room }, room);
});
