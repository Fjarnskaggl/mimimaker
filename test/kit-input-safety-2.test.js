// A kit can come from anyone: a share link, an opened file or a gallery kit.
// Second round (#1): lighting, textures, numbers and names from such a kit
// must not turn into markup, NaN geometry or minutes of work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compileKit, sanitizeKit, kitInputProblems } from '../src/kit.js';
import { defaultKit, CATALOG } from '../src/catalog.js';
import { normalizeKit } from '../src/app/kitio.js';
import * as LIGHTING from '../src/lighting.js';
import { planSVG } from '../src/planview.js';
import { guideHTML } from '../src/guide.js';
import { kitPrintCutFiles, printSheets, printSheetSVG } from '../src/export/printcut.js';
import { textureSVG } from '../src/textures/index.js';
import * as LOOK from '../src/textures/look.js';

// looked up when called, so each test fails on its own before these exist
const { normalizeLighting, resolveLook } = { ...LIGHTING, ...LOOK };
const lightingProblems = (...a) => LIGHTING.lightingProblems(...a);
const cleanTextureSpec = (...a) => LOOK.cleanTextureSpec(...a);
import { validateEntry, FORMAT, FORMAT_VERSION } from '../src/share.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { creatorBundle } from '../src/share/bundle.js';
import { slug } from '../src/app/files.js';
import { sheetFileName } from '../src/svg.js';

const IMG = '<img src=x onerror=alert(1)>';
const SCRIPT = '"/><script>alert(1)</script><x a="';
const injected = (s) => /<img|<script/i.test(s);
const entry = (kit) => ({ format: FORMAT, formatVersion: FORMAT_VERSION, meta: { id: 'tiny-den', title: 'Tiny den', author: 'someone', licence: 'CC-BY-4.0' }, kit });
const hasNaN = (compiled) => compiled.parts.some((p) => p.polys.some((loop) => loop.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) || !Number.isFinite(p.w) || !Number.isFinite(p.h));
const timed = (fn) => { const t0 = performance.now(); const v = fn(); return [v, performance.now() - t0]; };

const hostileLighting = () => ({
  enabled: true, holeDiameter: 'abc',
  power: { wall: IMG, kind: IMG, supply: IMG, mount: IMG, switch: IMG, switchAt: IMG, pos: 'abc', elev: 'abc' },
  leds: [{ mount: IMG, wall: IMG, color: IMG, effect: IMG, name: 42, pos: 'abc', elev: 'abc', x: 'abc', y: 'abc' }],
});

// ------------------------------------------------------- 1. lighting markup
test('plan: the power box wall and an LED mount never reach the plan as markup', () => {
  const kit = normalizeKit({ lighting: { enabled: true, power: { wall: IMG }, leds: [{ mount: IMG, wall: 'back', pos: 50, elev: 100 }] } });
  assert.equal(injected(planSVG(kit)), false);
  // and the plan escapes them even when a raw kit gets there
  const raw = defaultKit();
  raw.lighting = { enabled: true, holeDiameter: 3, power: { wall: IMG, pos: 20, elev: 20 }, leds: [{ mount: IMG, wall: 'back', pos: 50, elev: 100 }] };
  assert.equal(injected(planSVG(raw)), false);
});

test('normalizeLighting: every power and LED field is one of its known values', () => {
  const L = normalizeLighting(hostileLighting());
  assert.equal(L.holeDiameter, 3);
  assert.equal(L.power.wall, 'back');
  assert.equal(L.power.kind, 'battery');
  for (const k of ['supply', 'mount', 'switch', 'switchAt']) assert.equal(k in L.power, false, k);
  assert.equal(L.power.pos, 20);
  assert.equal(L.power.elev, 20);
  const [led] = L.leds;
  assert.equal(led.mount, 'wall');
  assert.equal(led.wall, 'back');
  assert.equal(led.color, 'warm');
  assert.equal(led.name, '');
  assert.equal('effect' in led, false);
  for (const k of ['pos', 'elev', 'x', 'y']) assert.equal(k in led, false, k);
  assert.equal(normalizeLighting({ holeDiameter: 50 }).holeDiameter, 8);
  assert.equal(normalizeLighting({ holeDiameter: 0.1 }).holeDiameter, 1);
});

test('normalizeLighting: real settings are kept (supplies, mounts, switches, effects, the cable cover)', () => {
  const L = {
    enabled: true, holeDiameter: 2.5,
    power: { wall: 'left', pos: 30, elev: 10, kind: 'usb', supply: 'usb', mount: 'base', switch: 'push', switchAt: 'left' },
    leds: [
      { name: 'Fan', mount: 'ceiling', x: 50, y: 60, color: 'cool', effect: 'fan', sizeMm: 60 },
      { name: 'Strip', mount: 'wall', wall: 'right', pos: 40, elev: 120, color: 'amber', effect: 'strip', lengthMm: 100, ledsPerM: 60 },
    ],
    cover: { enabled: true, frameMaterial: 'chip2', panelMaterial: 'card110', moved: { from: [20, 20], to: [40, 30] } },
  };
  assert.deepEqual(normalizeLighting(structuredClone(L)), L);
  assert.deepEqual(lightingProblems(L), []);
});

test('lightingProblems: names each bad lighting field', () => {
  const p = lightingProblems(hostileLighting()).join('\n');
  for (const f of ['holeDiameter', 'power.wall', 'power.kind', 'power.supply', 'power.mount', 'power.switch', 'power.switchAt', 'power.pos', 'leds[0].mount', 'leds[0].wall', 'leds[0].color', 'leds[0].effect', 'leds[0].name', 'leds[0].pos']) {
    assert.match(p, new RegExp(`(^|\\n)${f.replace(/[[\].]/g, '\\$&')} `), f);
  }
});

test('gallery: a kit with markup in its lighting is rejected, naming the field', () => {
  const kit = defaultKit();
  kit.lighting = { ...kit.lighting, power: { ...kit.lighting.power, wall: IMG } };
  const errs = validateEntry(entry(kit));
  assert.ok(errs.some((e) => /kit\.lighting\.power\.wall/.test(e)), errs.join('\n'));
  const kit2 = defaultKit();
  kit2.lighting = { ...kit2.lighting, leds: [{ ...kit2.lighting.leds[0], mount: IMG }] };
  assert.ok(validateEntry(entry(kit2)).some((e) => /kit\.lighting\.leds\[0\]\.mount/.test(e)));
});

// ------------------------------------------------------- 2. texture markup
const hostileLook = (params) => ({ textures: { paper: { id: 'wallpaper-stripes', params: { colors: [SCRIPT, SCRIPT], ...params } }, card65: { id: 'wood-planks', params: { colors: [SCRIPT] }, seed: 'abc' } } });

test('print then cut: texture colours with markup never reach the downloaded SVG', () => {
  const kit = normalizeKit({ ...defaultKit(), look: hostileLook() });
  const files = kitPrintCutFiles(compileKit(kit), kit);
  assert.ok(files.length);
  for (const f of files.filter((x) => x.name.endsWith('.svg'))) assert.equal(injected(f.data), false, f.name);
  // the sinks escape too, for a raw kit
  const raw = { ...defaultKit(), look: hostileLook() };
  const { sheets } = printSheets(compileKit(raw), raw);
  for (const s of sheets) assert.equal(injected(printSheetSVG(s, { scale: 24 })), false);
  assert.equal(injected(textureSVG('wallpaper-stripes', { width: 20, height: 20, params: { colors: [SCRIPT, SCRIPT] } })), false);
  assert.equal(injected(textureSVG('wallpaper-sprig', { width: 20, height: 20, params: { colors: [SCRIPT, SCRIPT, SCRIPT] } })), false);
});

test('cleanTextureSpec: keeps a real spec, drops unknown textures and bad params', () => {
  const good = { id: 'tiles', params: { tileSize: 20, checker: true, colors: ['#efe9dd', '#33424a', '#c9c1b3'] }, seed: 7 };
  assert.deepEqual(cleanTextureSpec(structuredClone(good)), good);
  assert.equal(cleanTextureSpec(null), null);
  assert.equal(cleanTextureSpec({ id: IMG }), null);
  assert.equal(cleanTextureSpec({ id: 'toString' }), null);
  const c = cleanTextureSpec({ id: 'tiles', params: { tileSize: 1e-4, grout: 'abc', checker: 'yes', colors: [IMG], evil: IMG }, seed: 'abc' });
  assert.equal(c.params.tileSize, 7.5);
  assert.equal(c.params.grout, 0.3);
  assert.equal(c.params.checker, false);
  assert.deepEqual(c.params.colors, ['#efe9dd', '#3b4a52', '#c4bcae']);
  assert.equal('evil' in c.params, false);
  assert.equal('seed' in c, false);
  assert.equal(cleanTextureSpec({ id: 'tiles', params: { tileSize: 1e9 } }).params.tileSize, 150);
  assert.equal(cleanTextureSpec({ id: 'book-spines', params: { band: IMG } }).params.band, '#d9c48a');
  // resolveLook goes through it
  const look = resolveLook({ ...defaultKit(), look: hostileLook({ stripeWidth: 1e-4 }) });
  assert.ok(look.paper.params.colors.every((x) => /^#[0-9a-f]+$/i.test(x)));
  assert.equal(look.paper.params.stripeWidth, 2);
});

test('gallery: a kit with a bad texture is rejected, naming the field', () => {
  const errs = validateEntry(entry({ ...defaultKit(), look: hostileLook() }));
  assert.ok(errs.some((e) => /kit\.look\.textures\.paper\.params\.colors/.test(e)), errs.join('\n'));
});

// ------------------------------------------------------------- 3. DoS
test('texture sizes: a tiny stripe width prints quickly once normalized', () => {
  const kit = normalizeKit({ ...defaultKit(), look: { textures: { paper: { id: 'wallpaper-stripes', params: { stripeWidth: 1e-4 } }, card65: { id: 'wood-planks', params: { plankWidth: 1e-4 } } } } });
  const look = resolveLook(kit);
  assert.ok(look.paper.params.stripeWidth >= 2 && look.card65.params.plankWidth >= 6, 'held to half the default');
  const [, ms] = timed(() => kitPrintCutFiles(compileKit(kit), kit));
  assert.ok(ms < 4000, `${ms.toFixed(0)} ms`);
});

test('piece params: a huge shelf count is clamped to the piece maximum and compiles quickly', () => {
  const max = CATALOG.bookshelf.params.find((p) => p.key === 'shelves').max;
  const kit = normalizeKit({ ...defaultKit(), items: [{ type: 'bookshelf', material: 'bass16', x: 10, y: 0, rot: 0, params: { ...CATALOG.bookshelf.defaults, shelves: 1e6 } }] });
  assert.equal(kit.items[0].params.shelves, max);
  const [compiled, ms] = timed(() => compileKit(kit));
  assert.ok(compiled.parts.length && ms < 2000, `${ms.toFixed(0)} ms`);
});

test('piece params: not-a-number goes to the default, out-of-range is clamped, bad selects and unknown keys go', () => {
  const d = CATALOG.bookshelf.defaults;
  const kit = normalizeKit({ items: [
    { type: 'bookshelf', material: 'bass16', x: 10, y: 0, rot: 0, params: { w: 'abc', d: -5, h: 1e9, shelves: 2, evil: IMG } },
    { type: 'rug', material: 'felt', x: 10, y: 50, rot: 0, params: { ...CATALOG.rug.defaults, shape: IMG } },
  ] });
  const [shelf, rug] = kit.items;
  const def = (k) => CATALOG.bookshelf.params.find((p) => p.key === k);
  assert.equal(shelf.params.w, d.w);
  assert.equal(shelf.params.d, def('d').min);
  assert.equal(shelf.params.h, def('h').max);
  assert.equal(shelf.params.shelves, 2);
  assert.equal('evil' in shelf.params, false);
  assert.equal(rug.params.shape, CATALOG.rug.defaults.shape);
  const p = kitInputProblems({ ...defaultKit(), items: [{ type: 'bookshelf', material: 'bass16', x: 10, y: 0, rot: 0, params: { shelves: 1e6 } }] }).join('\n');
  assert.match(p, /items\[0\]\.params\.shelves/);
});

test('items: 5,000 pieces are cut to 500, and the cut is reported', () => {
  const many = Array.from({ length: 5000 }, () => ({ type: 'rug', material: 'felt', x: 10, y: 10, rot: 0 }));
  assert.equal(normalizeKit({ items: many }).items.length, 500);
  assert.ok(kitInputProblems({ ...defaultKit(), items: many }).some((p) => /^items /.test(p) && /500/.test(p)));
});

// ------------------------------------------------------------- 4. numbers
const hostileNumbers = () => ({
  ...defaultKit(),
  scale: `24</p>${IMG}`, fingerWidth: 'abc', tabWidth: 'abc',
  room: { ...defaultKit().room, width: 'abc', depth: 'abc', height: 'abc', ceiling: 'abc', wallpaper: { enabled: 'yes', material: 42 } },
  items: defaultKit().items.map((it) => ({ ...it, x: 'abc', y: 'abc', pos: 'abc', elev: 'abc', rot: 'abc' })),
  openings: defaultKit().openings.map((o) => ({ ...o, kind: IMG, pos: 'abc', sill: 'abc', width: 'abc', height: 'abc', trim: 'abc' })),
  lighting: { ...defaultKit().lighting, leds: defaultKit().lighting.leds.map((l) => ({ ...l, pos: 'abc', elev: 'abc', x: 'abc', y: 'abc' })) },
});

test('numbers: strings where numbers go are replaced, and nothing compiles to NaN', () => {
  const base = defaultKit();
  const kit = normalizeKit(hostileNumbers());
  assert.equal(kit.scale, defaultKit().scale, 'the default scale');
  assert.equal(kit.fingerWidth, 0);
  assert.equal(kit.tabWidth, 5);
  assert.equal(kit.room.width, base.room.width);
  assert.equal(kit.room.depth, base.room.depth);
  assert.equal(kit.room.height, base.room.height);
  assert.equal(typeof kit.room.ceiling, 'boolean');
  assert.equal(typeof kit.room.wallpaper.enabled, 'boolean');
  assert.equal(typeof kit.room.wallpaper.material, 'string');
  for (const it of kit.items) {
    for (const k of ['x', 'y', 'pos', 'elev']) assert.ok(!(k in it) || Number.isFinite(it[k]), k);
    assert.ok([0, 90, 180, 270].includes(it.rot));
  }
  for (const o of kit.openings) {
    assert.ok(['window', 'arch', 'round', 'door', 'archdoor'].includes(o.kind));
    for (const k of ['pos', 'sill', 'width', 'height']) assert.ok(Number.isFinite(o[k]), k);
    assert.equal(typeof o.trim, 'boolean');
  }
  assert.equal(hasNaN(compileKit(kit)), false);
});

test('numbers: room sizes are held to 20…1000 cm, finger and tab widths to the inspector ranges', () => {
  const kit = normalizeKit({ room: { width: 1e6, depth: 1, height: -5 }, fingerWidth: 99, tabWidth: 0.1 });
  assert.equal(kit.room.width, 1000);
  assert.equal(kit.room.depth, 20);
  assert.equal(kit.room.height, 20);
  assert.equal(kit.fingerWidth, 30);
  assert.equal(kit.tabWidth, 1);
  const o = normalizeKit({ openings: [{ wall: 'back', kind: 'window', pos: -4, sill: 90, width: 1e6, height: 1 }] }).openings[0];
  assert.equal(o.width, 1000);
  assert.equal(o.height, 5);
  assert.ok(o.pos >= 0);
});

test('guide: a scale with markup never reaches the guide', () => {
  const kit = normalizeKit(hostileNumbers());
  assert.equal(injected(guideHTML(kit, compileKit(kit))), false);
  const raw = { ...defaultKit(), scale: `24${IMG}` };
  const compiled = compileKit({ ...raw, scale: 24 });
  assert.equal(injected(guideHTML(raw, compiled)), false);
});

test('gallery: bad numbers are rejected, naming the field', () => {
  const errs = validateEntry(entry(hostileNumbers())).join('\n');
  for (const f of ['scale', 'fingerWidth', 'tabWidth', 'room.width', 'room.ceiling', 'items[0].x', 'items[0].rot', 'openings[0].kind', 'openings[0].pos', 'lighting.leds[0].pos']) {
    assert.ok(errs.includes(`kit.${f}`), `${f}\n${errs}`);
  }
});

// ------------------------------------------------------------- 5. names
test('names: a kit or material name that is not text is replaced, and file names still work', () => {
  const kit = normalizeKit({ ...defaultKit(), name: 42, materials: defaultKit().materials.map((m) => ({ ...m, name: 42 })) });
  assert.equal(typeof kit.name, 'string');
  assert.ok(kit.materials.every((m) => typeof m.name === 'string' && m.name));
  assert.doesNotThrow(() => slug(kit.name));
  assert.doesNotThrow(() => creatorBundle(kit, { dryRun: true }));
  const compiled = compileKit(kit);
  assert.doesNotThrow(() => compiled.sheets.map(sheetFileName));
  const p = kitInputProblems({ ...defaultKit(), name: 42, materials: defaultKit().materials.map((m) => ({ ...m, name: 42 })) }).join('\n');
  assert.match(p, /(^|\n)name /);
  assert.match(p, /materials\[0\]\.name/);
});

test('normalizeKit: JSON that is not an object is refused with a plain message', () => {
  for (const v of [null, 42, 'abc', [1, 2]]) assert.throws(() => normalizeKit(v), /That file isn't a mimimaker kit\./);
});

// ------------------------------------------------------ real kits unchanged
test('every gallery kit and room type comes back unchanged and validates with no problems', () => {
  const dir = new URL('../kits/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.kit.json'));
  assert.ok(files.length);
  for (const f of files) {
    const e = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    assert.deepEqual(validateEntry(e), [], f);
    assert.deepEqual(kitInputProblems(e.kit), [], f);
    assert.deepEqual(sanitizeKit(structuredClone(e.kit)), e.kit, f);
    assert.deepEqual(normalizeLighting(structuredClone(e.kit.lighting)), e.kit.lighting, f);
  }
  for (const rt of ROOM_TYPES) {
    const kit = applyRoomType(defaultKit(), rt.id);
    assert.deepEqual(kitInputProblems(kit), [], rt.id);
    assert.deepEqual(sanitizeKit(structuredClone(kit)), kit, rt.id);
    assert.deepEqual(normalizeLighting(structuredClone(kit.lighting)), kit.lighting, rt.id);
  }
});

test('a book-nook shell keeps the room size it sets, even metres at 1:87', async () => {
  const { SHELLS } = await import('../src/shells/index.js');
  const { setShellType } = await import('../src/ui/t2.js');
  for (const type of Object.keys(SHELLS)) {
    for (const scale of [12, 24, 87]) {
      const kit = { ...defaultKit(), scale };
      setShellType(kit, type);
      assert.deepEqual(kitInputProblems(kit), [], `${type} 1:${scale}`);
      assert.deepEqual(sanitizeKit(structuredClone(kit)), kit, `${type} 1:${scale}`);
    }
  }
});

test('an opening missing its sill, width or height gets the same default as a new one, so nothing compiles to NaN', async () => {
  const { normalizeKit } = await import('../src/app/kitio.js');
  const { compileKit } = await import('../src/kit.js');
  const kit = normalizeKit({ openings: [{ wall: 'back', kind: 'window' }, { wall: 'right', kind: 'door' }] });
  assert.deepEqual(kit.openings.map(({ sill, width, height }) => [sill, width, height]), [[90, 60, 90], [0, 80, 200]]);
  for (const o of kit.openings) assert.ok(Number.isFinite(o.pos), 'a position along the wall');
  const c = compileKit(kit);
  for (const p of c.parts) for (const poly of p.polys) for (const [x, y] of poly) assert.ok(Number.isFinite(x) && Number.isFinite(y), p.name);
});
