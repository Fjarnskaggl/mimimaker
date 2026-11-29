// A kit can come from anyone: a share link, an opened file or a gallery kit.
// Its values must never turn into markup in the app, the plan or the guide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit, sanitizeKit, kitInputProblems } from '../src/kit.js';
import { defaultKit, CATALOG } from '../src/catalog.js';
import { withMaterialDefaults, DEFAULT_MATERIALS } from '../src/materials.js';
import { guideHTML } from '../src/guide.js';
import { sheetPreviewSVG } from '../src/svg.js';
import { planSVG } from '../src/planview.js';
import { validateEntry, FORMAT, FORMAT_VERSION } from '../src/share.js';

const PAYLOAD = '"/><img src=x onerror=alert(1)><x a="';
const injected = (s) => /<img/i.test(s); // escaped markup (&lt;img) is just text

/** A default kit whose every material carries the payload in its colour, thickness and sheet. */
function hostileMaterials(kit) {
  kit.materials = kit.materials.map((m) => ({ ...m, color: PAYLOAD, thickness: `2${PAYLOAD}`, sheet: [`279${PAYLOAD}`, 279] }));
  return kit;
}

test('withMaterialDefaults: a colour that is not a hex colour falls back to the preset', () => {
  const chip = DEFAULT_MATERIALS.find((m) => m.id === 'chip2');
  assert.equal(withMaterialDefaults({ ...chip, color: PAYLOAD }).color, chip.color);
  assert.equal(withMaterialDefaults({ ...chip, color: 'red; background:url(x)' }).color, chip.color);
  assert.match(withMaterialDefaults({ id: 'custom9', name: 'Mine', tool: 'fine', color: PAYLOAD }).color, /^#[0-9a-f]{6}$/i);
});

test('withMaterialDefaults: valid hex colours, thicknesses and sheets are kept as they are', () => {
  const m = withMaterialDefaults({ id: 'custom1', name: 'Mine', tool: 'fine', color: '#AbC', thickness: 0.4, sheet: [200, 150] });
  assert.equal(m.color, '#AbC');
  assert.equal(m.thickness, 0.4);
  assert.deepEqual(m.sheet, [200, 150]);
  for (const d of DEFAULT_MATERIALS) {
    const out = withMaterialDefaults(d);
    assert.equal(out.color, d.color);
    assert.equal(out.thickness, d.thickness);
    assert.deepEqual(out.sheet, d.sheet);
  }
});

test('withMaterialDefaults: a thickness or sheet that is not a positive number falls back to the preset', () => {
  const chip = DEFAULT_MATERIALS.find((m) => m.id === 'chip2');
  const out = withMaterialDefaults({ ...chip, thickness: `2${PAYLOAD}`, sheet: [`279${PAYLOAD}`, 279] });
  assert.equal(out.thickness, chip.thickness);
  assert.deepEqual(out.sheet, chip.sheet);
  const bad = withMaterialDefaults({ id: 'custom2', name: 'Mine', tool: 'fine', thickness: -1, sheet: [0, 10] });
  assert.ok(Number.isFinite(bad.thickness) && bad.thickness > 0);
  assert.ok(bad.sheet.length === 2 && bad.sheet.every((v) => Number.isFinite(v) && v > 0));
});

test('sanitizeKit: drops openings and wall pieces on a wall that is not back, left or right', () => {
  const kit = defaultKit();
  kit.openings = [
    { kind: 'window', wall: 'back', pos: 20, elev: 30, width: 30, height: 30 },
    { kind: 'window', wall: `<img src=x onerror=alert(1)>`, pos: 20, elev: 30, width: 30, height: 30 },
  ];
  const wallType = Object.keys(CATALOG).find((t) => CATALOG[t].placement === 'wall');
  kit.items = [
    { type: wallType, params: {}, material: 'card110', wall: 'left', pos: 10, elev: 40 },
    { type: wallType, params: {}, material: 'card110', wall: PAYLOAD, pos: 10, elev: 40 },
  ];
  const out = sanitizeKit(kit);
  assert.deepEqual(out.openings.map((o) => o.wall), ['back']);
  assert.deepEqual(out.items.map((i) => i.wall), ['left']);
});

test('sanitizeKit: drops pieces whose type is an inherited name rather than a catalogue piece', () => {
  const kit = defaultKit();
  kit.items = [
    { type: 'armchair', params: {}, material: 'card110', x: 10, y: 10, rot: 0 },
    { type: 'toString', params: {}, material: 'card110', x: 10, y: 10, rot: 0 },
    { type: '__proto__', params: {}, material: 'card110', x: 10, y: 10, rot: 0 },
    { type: 'constructor', params: {}, material: 'card110', x: 10, y: 10, rot: 0 },
    { type: 42, params: {}, material: 'card110', x: 10, y: 10, rot: 0 },
  ];
  const out = sanitizeKit(kit);
  assert.deepEqual(out.items.map((i) => i.type), ['armchair']);
  assert.doesNotThrow(() => compileKit(out));
});

test('sanitizeKit: a normal kit comes back unchanged, and the input is not modified', () => {
  const kit = defaultKit();
  const before = structuredClone(kit);
  assert.deepEqual(sanitizeKit(kit), before);
  const hostile = hostileMaterials(defaultKit());
  hostile.openings = [{ kind: 'window', wall: PAYLOAD, pos: 20, elev: 30, width: 30, height: 30 }];
  const copy = structuredClone(hostile);
  sanitizeKit(hostile);
  assert.deepEqual(hostile, copy);
});

test('kitInputProblems: names each unsafe value, and finds none in a normal kit', () => {
  assert.deepEqual(kitInputProblems(defaultKit()), []);
  const kit = hostileMaterials(defaultKit());
  kit.openings = [{ kind: 'window', wall: PAYLOAD, pos: 20, elev: 30, width: 30, height: 30 }];
  kit.items = [{ type: 'toString', params: {}, material: 'card110', x: 10, y: 10, rot: 0 }];
  const p = kitInputProblems(kit).join('\n');
  assert.match(p, /materials\[0\]\.color/);
  assert.match(p, /materials\[0\]\.thickness/);
  assert.match(p, /materials\[0\]\.sheet/);
  assert.match(p, /openings\[0\]\.wall/);
  assert.match(p, /items\[0\]\.type/);
});

test('guide: material colour, thickness and sheet size are escaped even when they hold markup', () => {
  const kit = hostileMaterials(defaultKit());
  const compiled = compileKit(defaultKit());
  // the compiled sheets carry the hostile materials, the way a raw gallery kit would
  compiled.usedMats = compiled.usedMats.map((m) => ({ ...m, color: PAYLOAD, thickness: PAYLOAD, sheet: [PAYLOAD, PAYLOAD] }));
  assert.equal(injected(guideHTML(kit, compiled)), false);
});

test('sheet preview: the material colour is escaped', () => {
  const compiled = compileKit(defaultKit());
  const sheet = { ...compiled.sheets[0], material: { ...compiled.sheets[0].material, color: PAYLOAD } };
  assert.equal(injected(sheetPreviewSVG(sheet)), false);
});

test('plan: an opening or wall piece on an unknown wall is escaped', () => {
  const kit = defaultKit();
  kit.openings = [{ kind: 'window', wall: '<img src=x onerror=alert(1)>', pos: 20, elev: 30, width: 30, height: 30 }];
  const wallType = Object.keys(CATALOG).find((t) => CATALOG[t].placement === 'wall');
  kit.items = [{ type: wallType, params: { ...CATALOG[wallType].defaults }, material: 'card110', wall: '<img src=x onerror=alert(1)>', pos: 10, elev: 40 }];
  assert.equal(injected(planSVG(kit)), false);
});

test('gallery: a kit with an unsafe colour or wall is rejected with a clear message', () => {
  const entry = (kit) => ({ format: FORMAT, formatVersion: FORMAT_VERSION, meta: { id: 'tiny-den', title: 'Tiny den', author: 'someone', licence: 'CC-BY-4.0' }, kit });
  assert.deepEqual(validateEntry(entry(defaultKit())), []);
  const errs = validateEntry(entry(hostileMaterials(defaultKit())));
  assert.ok(errs.some((e) => /materials\[0\]\.color/.test(e)), errs.join('\n'));
});
