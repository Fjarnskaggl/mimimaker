// A kit can come from anyone (#1, third round): numbers with no upper bound,
// thousands of openings, inherited names and odd types must not hang a
// compile, throw, or reach the drawings as Infinity / NaN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compileKit, sanitizeKit, kitInputProblems } from '../src/kit.js';
import * as KIT from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { normalizeKit } from '../src/app/kitio.js';
import { normalizeLighting, lightingProblems } from '../src/lighting.js';
import { machineFor, cleanOverrides, materialProblems, withMaterialDefaults, MACHINES } from '../src/materials.js';
import { validateEntry, FORMAT, FORMAT_VERSION } from '../src/share.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { billOfMaterials, bomCurrency } from '../src/build/bom.js';
import { planSVG } from '../src/planview.js';
import { zipCutFiles } from '../src/export/bundle.js';

const entry = (kit) => ({ format: FORMAT, formatVersion: FORMAT_VERSION, meta: { id: 'tiny-den', title: 'Tiny den', author: 'someone', licence: 'CC-BY-4.0' }, kit });
const timed = (fn) => { const t0 = performance.now(); const v = fn(); return [v, performance.now() - t0]; };
const finite = (compiled) => compiled.parts.every((p) => Number.isFinite(p.w) && Number.isFinite(p.h) && p.polys.every((l) => l.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))));
const problemsOf = (kit) => kitInputProblems(kit).join('\n');

// ------------------------------------------------- 1. positions with no top
test('openings: pos and sill are held to the longest wall a room can have', () => {
  for (const v of [1e5, 1e308]) {
    const kit = normalizeKit({ openings: [{ wall: 'back', kind: 'window', pos: v, sill: v, width: 60, height: 90 }, { wall: 'left', kind: 'door', pos: v, sill: 0, width: 80, height: 200 }] });
    assert.equal(kit.openings[0].pos, 1000);
    assert.equal(kit.openings[0].sill, 1000);
    assert.equal(kit.openings[1].pos, 1000);
    const [c, ms] = timed(() => compileKit(kit));
    assert.ok(finite(c));
    assert.ok(ms < 3000, `${ms} ms`);
  }
  const p = problemsOf({ ...defaultKit(), openings: [{ wall: 'back', kind: 'window', pos: 1e5, sill: 1e308, width: 60, height: 90 }] });
  assert.match(p, /openings\[0\]\.pos/);
  assert.match(p, /openings\[0\]\.sill/);
  assert.notDeepEqual(validateEntry(entry({ ...defaultKit(), openings: [{ wall: 'back', kind: 'window', pos: 1e5, sill: 90, width: 60, height: 90, trim: true }] })), []);
});

test('lighting: LED and power box positions are bounded', () => {
  const L = normalizeLighting({ enabled: true, power: { wall: 'back', pos: 1e308, elev: -1e308 },
    leds: [{ mount: 'wall', wall: 'back', pos: 1e308, elev: 1e5 }, { mount: 'ceiling', x: 1e308, y: -1e308 }] });
  for (const v of [L.power.pos, L.power.elev, L.leds[0].pos, L.leds[0].elev, L.leds[1].x, L.leds[1].y]) {
    assert.ok(Number.isFinite(v) && Math.abs(v) <= 20000, String(v));
  }
  const p = lightingProblems({ power: { pos: 1e308 }, leds: [{ pos: 1e308, elev: 1e5, x: 1e308, y: -1e308 }] }).join('\n');
  for (const f of ['power.pos', 'leds[0].pos', 'leds[0].elev', 'leds[0].x', 'leds[0].y']) assert.match(p, new RegExp(f.replace(/[[\].]/g, '\\$&')), f);
  const kit = normalizeKit({ lighting: { enabled: true, power: { wall: 'back', pos: 1e308, elev: 1e308 }, leds: [{ mount: 'wall', wall: 'back', pos: 1e308, elev: 1e308 }] } });
  const [c, ms] = timed(() => compileKit(kit));
  assert.ok(finite(c));
  assert.ok(ms < 3000, `${ms} ms`);
  assert.notDeepEqual(validateEntry(entry({ ...defaultKit(), lighting: { ...defaultKit().lighting, leds: [{ mount: 'wall', wall: 'back', pos: 1e308, elev: 50 }] } })), []);
});

// --------------------------------------------------------- 2. many openings
test('openings: a kit keeps at most MAX_OPENINGS, and says so', () => {
  assert.equal(KIT.MAX_OPENINGS, 200);
  const many = Array.from({ length: 5000 }, (_, i) => ({ wall: 'back', kind: 'window', pos: i % 100, sill: 1, width: 5, height: 5 }));
  const [kit, ms0] = timed(() => normalizeKit({ openings: many }));
  assert.equal(kit.openings.length, 200);
  assert.ok(ms0 < 1000, `${ms0} ms`);
  assert.match(problemsOf({ ...defaultKit(), openings: many }), /openings has 5000 openings; only the first 200 are kept/);
});

// ------------------------------------------------- 3. inherited machine names
test('machine: names every object has are not machines', () => {
  for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.equal(machineFor({ machine: id }), MACHINES.maker, id);
    const kit = normalizeKit({ machine: id, machineOverrides: { [id]: { cut: [100, 100] }, constructor: { cut: [100, 100] } } });
    assert.equal(kit.machine, 'maker', id);
    assert.deepEqual(Object.keys(kit.machineOverrides), []);
    assert.doesNotThrow(() => compileKit(kit));
    assert.match(problemsOf({ ...defaultKit(), machine: id }), /(^|\n)machine /);
    assert.doesNotThrow(() => zipCutFiles({ ...defaultKit(), machine: id }, compileKit(defaultKit()), compileKit, { allMachines: true }));
  }
  assert.deepEqual(cleanOverrides({ constructor: { kerf: 0.1 }, laser: { kerf: 0.1 } }), { laser: { kerf: 0.1 } });
  assert.match(problemsOf({ ...defaultKit(), machineOverrides: { constructor: { cut: [100, 100] } } }), /machineOverrides\.constructor/);
  // a real machine and its edits come through untouched
  const ok = normalizeKit({ machine: 'laser', machineOverrides: { laser: { kerf: 0.2 } } });
  assert.equal(ok.machine, 'laser');
  assert.deepEqual(ok.machineOverrides, { laser: { kerf: 0.2 } });
});

// ------------------------------------------------------------- 4. currency
test('currency: only short text is kept, and the bill never throws', () => {
  for (const v of [5, {}, ['€'], 'x'.repeat(50)]) {
    const kit = normalizeKit({ currency: v });
    assert.ok(!('currency' in kit) || (typeof kit.currency === 'string' && kit.currency.length <= 4), String(v));
    assert.match(problemsOf({ ...defaultKit(), currency: v }), /(^|\n)currency /);
  }
  assert.equal(normalizeKit({ currency: '€' }).currency, '€');
  // even a raw kit (one that skipped normalizeKit) gets a bill
  const raw = { ...defaultKit(), currency: 5 };
  assert.equal(typeof bomCurrency(raw), 'string');
  assert.doesNotThrow(() => billOfMaterials(raw, compileKit(raw)));
});

// ---------------------------------------------------------- 5. thickness
test('materials: thickness is held to 0.05…20 mm', () => {
  const m = defaultKit().materials[0];
  assert.equal(withMaterialDefaults({ ...m, thickness: 1e308 }).thickness, 20);
  assert.equal(withMaterialDefaults({ ...m, thickness: 1e-9 }).thickness, 0.05);
  assert.ok(materialProblems({ ...m, thickness: 1e308 }).some((p) => p.startsWith('thickness')));
  const kit = normalizeKit({ materials: defaultKit().materials.map((x) => ({ ...x, thickness: 1e308 })) });
  const c = compileKit(kit);
  assert.ok(finite(c));
  assert.doesNotMatch(planSVG(kit), /NaN|Infinity/);
  assert.match(problemsOf({ ...defaultKit(), materials: [{ ...m, thickness: 1e308 }] }), /materials\[0\]\.thickness/);
});

// ------------------------------------------------------- 6. piece positions
test('pieces: x, y, pos and elev are bounded, so the plan never says Infinity', () => {
  const it = { ...defaultKit().items[0] };
  const kit = normalizeKit({ items: [{ ...it, x: 1e308, y: -1e308, pos: 1e308, elev: -1e308 }] });
  for (const k of ['x', 'y', 'pos', 'elev']) assert.ok(Math.abs(kit.items[0][k]) <= 20000, k);
  assert.doesNotMatch(planSVG(kit), /NaN|Infinity/);
  assert.match(problemsOf({ ...defaultKit(), items: [{ ...it, x: 1e308 }] }), /items\[0\]\.x/);
});

// ------------------------------------------------------ real kits unchanged
test('every gallery kit and room type is unchanged by the new bounds', () => {
  const dir = new URL('../kits/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.kit.json'))) {
    const e = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    assert.deepEqual(validateEntry(e), [], f);
    assert.deepEqual(sanitizeKit(structuredClone(e.kit)), e.kit, f);
    assert.ok((e.kit.openings || []).length <= 200, f);
    for (const m of e.kit.materials || []) assert.deepEqual(withMaterialDefaults(m).thickness, m.thickness, f);
  }
  for (const rt of ROOM_TYPES) {
    const kit = applyRoomType(defaultKit(), rt.id);
    assert.deepEqual(kitInputProblems(kit), [], rt.id);
    assert.deepEqual(sanitizeKit(structuredClone(kit)), kit, rt.id);
    assert.ok(kit.openings.length <= 200, rt.id);
  }
});

// ---------------------------------------- shelled kits: the shell's own room
// A shell cuts the kit's openings into its walls and sizes its roof to the
// lights, so in a shelled kit they are held to the room the shell computes.
test('shells: a hostile opening or light leaves no part bigger than the shell at its widest gap', async () => {
  const { SHELLS } = await import('../src/shells/index.js');
  const { kitPrintCutFiles } = await import('../src/export/printcut.js');
  const most = KIT.SHELL_GAP_RANGE[1];
  const hostile = {
    opening: { openings: [{ kind: 'window', wall: 'back', pos: 1e9, sill: 1e9, width: 40, height: 40 }, { kind: 'window', wall: 'left', pos: 1e9, sill: 1e9, width: 40, height: 40 }] },
    light: { lighting: { enabled: true, power: { wall: 'back', pos: 1e9, elev: -1e9 }, leds: [{ mount: 'ceiling', x: 1e9, y: -1e9 }, { mount: 'wall', wall: 'back', pos: -1e9, elev: 1e9 }, { mount: 'floor', x: -1e9, y: 1e9 }] } },
  };
  for (const type of Object.keys(SHELLS)) for (const scale of [6, 24]) {
    for (const [what, extra] of Object.entries(hostile)) {
      const raw = { ...defaultKit(), scale, shell: { type, gap: { w: 200, h: 250, d: 180 }, params: {} }, ...extra };
      const kit = normalizeKit(raw);
      const [c, ms] = timed(() => compileKit(kit));
      const big = c.parts.filter((p) => p.w > most || p.h > most).map((p) => `${p.group}/${p.name} ${Math.round(p.w)}x${Math.round(p.h)}`);
      assert.deepEqual(big, [], `${type} ${what}`);
      assert.ok(ms < 3000, `${type} ${what}: compile ${ms} ms`);
      const [, ms2] = timed(() => kitPrintCutFiles(c, kit));
      assert.ok(ms2 < 3000, `${type} ${what}: print-then-cut ${ms2} ms`);
      assert.notDeepEqual(kitInputProblems(raw), [], `${type} ${what}`);
    }
  }
});

test('shells: an opening a little past the shell wall keeps its place and its warning', async () => {
  const { shellRoom } = await import('../src/shells/kit.js');
  const shell = { type: 'nook', gap: { w: 200, h: 250, d: 180 }, params: {} };
  const wall = shellRoom(normalizeKit({ ...defaultKit(), shell })).room.width; // cm, as the compiler sizes it
  const pos = Math.round(wall + 20);
  const kit = normalizeKit({ ...defaultKit(), shell, openings: [{ kind: 'window', wall: 'back', pos, sill: 10, width: 10, height: 10 }] });
  assert.equal(kit.openings[0].pos, pos);
  assert.ok(compileKit(kit).warnings.some((w) => /doesn't fit inside the wall/.test(w.msg)));
});
