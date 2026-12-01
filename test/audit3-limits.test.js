// Third audit (#1): the app never makes a kit the cleaner would cut, and a
// big book nook stays a kit the gallery takes.
// - Undo, redo and a reload pass the kit through the cleaner, which keeps at
//   most MAX_ITEMS pieces and MAX_LEDS lights: adding or duplicating past
//   that is refused with a plain message instead of being lost later.
// - A shell sets the room from its shelf gap (metres at 1:87), so the room of
//   a shelled kit isn't held to a cm range; the gap itself is bounded instead.
import { DEFAULT_GAP } from '../src/kit.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as KIT from '../src/kit.js';
import { MAX_ITEMS, compileKit, kitInputProblems, sanitizeKit } from '../src/kit.js';
import { MAX_LEDS } from '../src/lighting.js';
import { defaultKit, CATALOG } from '../src/catalog.js';
import { normalizeKit } from '../src/app/kitio.js';
import { validateEntry, FORMAT, FORMAT_VERSION } from '../src/share.js';
import { SHELLS } from '../src/shells/index.js';
import { setShellType, syncShellRoom } from '../src/ui/t2.js';

// looked up when called, so each test fails on its own before these exist
const kitFull = (...a) => KIT.kitFull(...a);
const GAP = () => KIT.SHELL_GAP_RANGE;

const floorType = Object.keys(CATALOG).find((t) => CATALOG[t].placement === 'floor');
const piece = (i) => ({ type: floorType, params: { ...CATALOG[floorType].defaults }, material: 'card110', x: 10 + (i % 20) * 5, y: 10, rot: 0 });
const led = () => ({ name: '', mount: 'ceiling', color: 'warm', x: 50, y: 50 });
const entry = (kit) => ({ format: FORMAT, formatVersion: FORMAT_VERSION, meta: { id: 'big-nook', title: 'Big nook', author: 'someone', licence: 'CC-BY-4.0' }, kit });

test('kitFull says plainly when a kit holds all the pieces or lights it can, and nothing before', () => {
  const kit = defaultKit();
  kit.items = Array.from({ length: MAX_ITEMS - 1 }, (_, i) => piece(i));
  kit.lighting.leds = Array.from({ length: MAX_LEDS - 1 }, led);
  assert.equal(kitFull(kit, 'piece'), null);
  assert.equal(kitFull(kit, 'light'), null);
  kit.items.push(piece(0));
  kit.lighting.leds.push(led());
  assert.equal(kitFull(kit, 'piece'), `A kit holds up to ${MAX_ITEMS} pieces. Remove one to add another.`);
  assert.equal(kitFull(kit, 'light'), `A kit holds up to ${MAX_LEDS} lights. Remove one to add another.`);
  // a full kit survives the cleaner whole, so undo, redo and a reload keep every piece
  const back = normalizeKit(JSON.parse(JSON.stringify(kit)));
  assert.equal(back.items.length, MAX_ITEMS);
  assert.equal(back.lighting.leds.length, MAX_LEDS);
});

async function editor(n) {
  const { createPlanEditor } = await import('../src/views/plan.js');
  const kit = defaultKit();
  kit.items = Array.from({ length: n }, (_, i) => piece(i));
  const calls = { restructured: 0, toasts: [] };
  const view = { sel: { kind: 'item', index: 0 }, tab: 'plan', step: 'design', snap: 5 };
  const ed = createPlanEditor({
    getKit: () => kit, view,
    select: (sel) => { view.sel = sel; },
    renderInspector: () => {}, markPlanPoint: () => {},
    changed: () => {}, restructured: () => { calls.restructured++; },
    undoToast: (msg) => calls.toasts.push(msg), toast: (msg) => calls.toasts.push(msg),
    undo: () => {}, redo: () => {}, closePops: () => false, closeDrawer: () => {},
  });
  return { ed, kit, view, calls };
}

test('duplicating the 500th piece is refused with the message; the 499th still duplicates', async () => {
  const full = await editor(MAX_ITEMS);
  full.ed.planAction('duplicate');
  assert.equal(full.kit.items.length, MAX_ITEMS, 'no copy past the cap');
  assert.deepEqual(full.calls.toasts, [`A kit holds up to ${MAX_ITEMS} pieces. Remove one to add another.`]);
  assert.deepEqual(full.view.sel, { kind: 'item', index: 0 }, 'the selection stays');
  assert.equal(full.calls.restructured, 0);

  const one = await editor(MAX_ITEMS - 1);
  one.ed.planAction('duplicate');
  assert.equal(one.kit.items.length, MAX_ITEMS);
  assert.deepEqual(one.calls.toasts, []);
});

test('a big book nook validates: 600 mm wide at 1:87 for every shell, and the widest gap at 1:24', () => {
  const [, max] = GAP();
  assert.equal(max, 2000);
  for (const [type, scale, w] of [...Object.keys(SHELLS).map((t) => [t, 87, 600]), ['nook', 48, 1100], ['nook', 24, max]]) {
    const kit = { ...defaultKit(), scale };
    setShellType(kit, type);
    kit.shell.gap.w = w;
    syncShellRoom(kit);
    assert.ok(kit.room.width > 1000, `${type} 1:${scale}: the room is wider than a plain room may be (${kit.room.width} cm)`);
    assert.deepEqual(kitInputProblems(kit), [], `${type} 1:${scale}`);
    assert.deepEqual(sanitizeKit(structuredClone(kit)), kit, `${type} 1:${scale}`);
    assert.deepEqual(validateEntry(entry(kit)), [], `${type} 1:${scale}`);
  }
});

test('a shelled kit\'s room still has to be positive numbers', () => {
  const kit = defaultKit();
  setShellType(kit, 'nook');
  for (const bad of [-5, 0, 'abc', Infinity]) {
    const k = structuredClone(kit);
    k.room.width = bad;
    assert.equal(kitInputProblems(k).length, 1, String(bad));
    const clean = sanitizeKit(k);
    assert.ok(Number.isFinite(clean.room.width) && clean.room.width > 0, String(bad));
  }
});

test('an untrusted shell gap is held to the range the gap fields allow, and compiles quickly', () => {
  const [min, max] = GAP();
  const kit = defaultKit();
  setShellType(kit, 'nook');
  kit.shell.gap = { w: 1e9, h: -4, d: 'abc' };
  kit.shell.clearance = 1e9;
  const problems = kitInputProblems(kit);
  for (const k of ['w', 'h', 'd']) assert.ok(problems.some((p) => p.startsWith(`shell.gap.${k} `)), `${k} is reported`);
  assert.ok(problems.some((p) => p.startsWith('shell.clearance ')));
  const clean = normalizeKit(kit);
  assert.deepEqual([clean.shell.gap.w, clean.shell.gap.h], [max, min]);
  assert.ok(Number.isFinite(clean.shell.gap.d) && clean.shell.gap.d >= min && clean.shell.gap.d <= max);
  assert.ok(clean.shell.clearance >= 0 && clean.shell.clearance <= 10);
  const t0 = Date.now();
  const c = compileKit(clean);
  assert.ok(c.parts.length > 0);
  assert.ok(Date.now() - t0 < 5000, `compiled in ${Date.now() - t0} ms`);
  // a gap that isn't an object gets the usual one back
  const k2 = structuredClone(kit);
  k2.shell.gap = 'wide';
  assert.ok(kitInputProblems(k2).some((p) => p.startsWith('shell.gap ')));
  assert.deepEqual(sanitizeKit(k2).shell.gap, DEFAULT_GAP);
  // a gap the fields could make comes back unchanged
  const ok = structuredClone(kit);
  ok.shell.gap = { w: max, h: min, d: 300 };
  ok.shell.clearance = 2;
  assert.deepEqual(kitInputProblems(ok), []);
});
