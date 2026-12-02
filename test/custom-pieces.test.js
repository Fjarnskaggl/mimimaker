// Custom pieces: a person's own piece (a flat, a block or a round) made in
// the piece builder, with their pictures on its faces as stickers. Each one
// becomes ordinary declarative piece data, so it compiles, cuts and is
// checked exactly like a catalogue piece.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, syncCustomPieces } from '../src/catalog.js';
import { compileKit, sanitizeKit } from '../src/kit.js';
import { normalizeKit } from '../src/app/kitio.js';
import { attachmentReport, narrowestStrip } from '../src/build/attach.js';
import { minJointFeature } from '../src/box.js';
import { validatePiece } from '../src/pieces/schema.js';
import { customPieceDef, newCustomPiece, customFaces, stickerDpi, CUSTOM_SHAPES, MAX_CUSTOM_PIECES } from '../src/pieces/custom.js';
import { DEFAULT_MATERIALS } from '../src/materials.js';

// a 1 × 1 transparent PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const IMG = { 'img-label01': { src: PNG, w: 800, h: 500 } };

/** Every shape the builder can make. */
const VARIANTS = [
  { shape: 'block', placement: 'floor' },
  { shape: 'block', placement: 'wall' },
  { shape: 'round', placement: 'floor' },
  ...['rect', 'arch', 'oval'].flatMap((outline) => [
    { shape: 'flat', outline, placement: 'wall' },
    { shape: 'flat', outline, placement: 'floor', stand: 'up' },
    { shape: 'flat', outline, placement: 'floor', stand: 'lie' },
  ]),
];

const kitWith = (cp, params = {}, material = 'chip15', extra = {}) => {
  const kit = { ...defaultKit(), scale: 24 }; // custom pieces are checked at 1:24, where blocks get thin
  kit.openings = [];
  kit.lighting = { ...(kit.lighting || {}), enabled: false, leds: [] };
  kit.room = { ...kit.room, width: 400, depth: 300, height: 300, wallpaper: { ...kit.room.wallpaper, enabled: false }, floor: { ...kit.room.floor, enabled: false } };
  kit.customPieces = [cp];
  kit.images = { ...IMG };
  syncCustomPieces(kit.customPieces);
  const def = CATALOG[cp.id];
  const item = { type: cp.id, params: { ...def.defaults, ...params }, material, ...extra };
  if (def.placement === 'wall') Object.assign(item, { wall: 'back', pos: 200, elev: 150 });
  else Object.assign(item, { x: 10, y: 10 });
  kit.items = [item];
  return kit;
};

test('the builder makes four kinds of shape, and every variant is valid piece data', () => {
  assert.deepEqual(CUSTOM_SHAPES, ['flat', 'block', 'round', 'cutout'].filter((s) => CUSTOM_SHAPES.includes(s)));
  for (const s of ['flat', 'block', 'round']) assert.ok(CUSTOM_SHAPES.includes(s), s);
  for (const v of VARIANTS) {
    const cp = newCustomPiece(v.shape, { ...v, label: 'My thing' });
    assert.match(cp.id, /^custom-[a-z0-9]+$/);
    assert.deepEqual(validatePiece(customPieceDef(cp)), [], JSON.stringify(v));
  }
});

test('custom pieces register in the catalogue and leave it again', () => {
  const a = newCustomPiece('block', { label: 'Tea crate' });
  const b = newCustomPiece('round', { label: 'Tea tin' });
  syncCustomPieces([a, b]);
  assert.equal(CATALOG[a.id].label, 'Tea crate');
  assert.equal(CATALOG[b.id].theme, 'My pieces');
  assert.equal(CATALOG[a.id].custom.id, a.id, 'the entry knows the piece it came from');
  syncCustomPieces([b]);
  assert.equal(CATALOG[a.id], undefined, 'a deleted piece leaves the catalogue');
  assert.ok(CATALOG.sofa, 'catalogue pieces stay');
  syncCustomPieces([]);
  assert.equal(CATALOG[b.id], undefined);
  // compiling some other kit (a thumbnail, a part count) never takes the open kit's pieces away
  syncCustomPieces([a]);
  compileKit(defaultKit());
  sanitizeKit({ ...defaultKit(), customPieces: [] });
  assert.ok(CATALOG[a.id], 'still there');
  syncCustomPieces([]);
});

test('every custom shape is held together and stands up, at every size, in every board and card', () => {
  const mats = DEFAULT_MATERIALS.filter((m) => m.kind === 'board' || (m.kind === 'card' && m.id !== 'acetate'));
  for (const v of VARIANTS) {
    const cp = newCustomPiece(v.shape, { ...v, label: 'Check' });
    syncCustomPieces([cp]);
    const def = CATALOG[cp.id];
    const nums = def.params.filter((q) => q.type === 'number');
    const sizes = [['default', {}], ['smallest', Object.fromEntries(nums.map((q) => [q.key, q.min]))], ['largest', Object.fromEntries(nums.map((q) => [q.key, q.max]))]];
    for (const m of mats) {
      for (const [label, params] of sizes) {
        const kit = kitWith(cp, params, m.id);
        const c = compileKit(kit);
        const [r] = attachmentReport(kit, c);
        const where = `${JSON.stringify(v)} ${label} in ${m.id}`;
        assert.ok(c.parts.length > 0, `${where}: no parts`);
        assert.deepEqual(r.floating.map((p) => p.name), [], `${where}: floats`);
        assert.deepEqual(r.crossings, [], `${where}: crossings`);
        if (label === 'default') {
          for (const p of c.parts) {
            const min = minJointFeature(c.machine, m);
            assert.ok(narrowestStrip(p.polys) >= min - 1e-6, `${where}: ${p.name} has a strip under ${min} mm`);
          }
        }
      }
    }
  }
});

test('a sticker on each face of a block: sized to the face, numbered, tied to the part it goes on', () => {
  const cp = newCustomPiece('block', { label: 'Tea crate', w: 40, d: 30, h: 25 });
  cp.stickers = { front: { image: 'img-label01', fit: 'fill' }, top: { image: 'img-label01', fit: 'fit' } };
  const kit = kitWith(cp);
  kit.scale = 12;
  const c = compileKit(kit);
  assert.equal(c.stickers.length, 2);
  const [s1, s2] = c.stickers;
  assert.equal(s1.id, 'S1');
  assert.equal(s1.face, 'front');
  assert.equal(s1.image, 'img-label01');
  // 40 × 25 cm at 1:12 is 33.3 × 20.8 mm; the sticker sits 0.3 mm inside each edge
  assert.ok(Math.abs(s1.w - (400 / 12 - 0.6)) < 0.01, `w ${s1.w}`);
  assert.ok(Math.abs(s1.h - (250 / 12 - 0.6)) < 0.01, `h ${s1.h}`);
  assert.equal(s2.face, 'top');
  assert.ok(Math.abs(s2.h - (300 / 12 - 0.6)) < 0.01, 'the top is width × depth');
  const front = c.parts.find((p) => p.id === s1.part);
  assert.ok(front, 'the front sticker names a cut part');
  assert.match(front.name, /front/);
  // the build steps say where each sticker goes, before the box is glued
  const steps = c.groups.find((g) => g.title === 'Tea crate').steps;
  const first = steps.findIndex((st) => /S1/.test(st));
  const glue = steps.findIndex((st) => /dry-fit|glue the tabs|glue layers/i.test(st));
  assert.ok(first >= 0, steps.join('\n'));
  assert.ok(first < glue, 'stickers go on while the parts are flat');
  assert.match(steps[first], new RegExp(`\\b${c.codes.get(s1.part)}\\b`)); // the part's code (K5)
  // the 3D faces it covers know their sticker, so the viewer can show it
  assert.ok(c.faces3d.some((f) => f.sticker === 'S1'));
});

test('stickers on a laminated block, a round and a flat find their parts too', () => {
  // a 3 cm block at 1:24 is 1.25 mm: too thin to joint in chipboard, so it is a stack of layers
  const thin = newCustomPiece('block', { label: 'Coaster', w: 30, d: 30, h: 3 });
  thin.stickers = { top: { image: 'img-label01' }, front: { image: 'img-label01' } };
  let c = compileKit(kitWith(thin));
  assert.ok(c.parts.every((p) => p.build?.role === 'layer' || !p.build), 'laminated');
  const top = c.stickers.find((s) => s.face === 'top');
  assert.ok(top.part, 'the top sticker goes on the top layer');
  const edge = c.stickers.find((s) => s.face === 'front');
  assert.equal(edge.part, null, 'a side of the stack is no one part');
  assert.ok(c.groups.at(-1).steps.some((st) => st.includes(edge.id) && /once/i.test(st)), 'it goes on once the stack is glued');

  const tin = newCustomPiece('round', { label: 'Tea tin', w: 20, d: 20, h: 30 });
  tin.stickers = { side: { image: 'img-label01' }, top: { image: 'img-label01' } };
  c = compileKit(kitWith(tin, {}, 'card110'));
  const side = c.stickers.find((s) => s.face === 'side');
  // wraps round the tin: as long as its outline, as tall as it is
  assert.ok(side.w > Math.PI * 200 / 24 - 2 && side.w < Math.PI * 200 / 24, `wrap ${side.w}`);
  assert.ok(Math.abs(side.h - (300 / 24 - 0.6)) < 0.01);
  assert.ok(side.part, 'the wrap goes on the side strip');

  const poster = newCustomPiece('flat', { label: 'Cat portrait', outline: 'arch', placement: 'wall', w: 30, h: 40 });
  poster.stickers = { front: { image: 'img-label01' } };
  c = compileKit(kitWith(poster, {}, 'card110'));
  const [p] = c.stickers;
  assert.ok(p.part);
  assert.ok(p.polys[0].length > 8, 'an arch sticker follows the arch');
});

test('a sticker whose picture is missing is left out, and faces a shape lacks are ignored', () => {
  const cp = newCustomPiece('round', { label: 'Tin' });
  cp.stickers = { side: { image: 'img-nothere' }, front: { image: 'img-label01' } };
  const c = compileKit(kitWith(cp, {}, 'card110'));
  assert.deepEqual(c.stickers, []);
  assert.deepEqual(customFaces(cp), ['side', 'top']);
});

test('print quality: dots per inch of a picture at its sticker size', () => {
  // 800 px across 33.3 mm is 610 dpi; filling 33.3 × 20.8 mm from 800 × 500 px crops to fit
  assert.equal(Math.round(stickerDpi({ w: 400 / 12, h: 250 / 12, fit: 'fill' }, { w: 800, h: 500 })), 610);
  // fitting a wide picture into a tall face: the width sets it
  assert.equal(Math.round(stickerDpi({ w: 25.4, h: 50.8, fit: 'fit' }, { w: 300, h: 100 })), 300);
});

test('kits keep their custom pieces and pictures, and drop what is unsafe', () => {
  const good = newCustomPiece('block', { label: 'Tea crate' });
  good.stickers = { front: { image: 'img-label01', fit: 'fill', zoom: 1.5, x: 0.2, y: 0.8 }, back: { image: 'img-gone' } };
  const kit = normalizeKit({
    ...defaultKit(),
    customPieces: [
      good,
      { id: 'sofa', shape: 'block', label: 'Not mine' }, // a catalogue id: not a custom piece
      { id: 'custom-x', shape: 'teapot', label: 'Bad shape' },
      { id: 'custom-y', shape: 'flat', label: '<b>' + 'x'.repeat(200), outline: 'star', w: 1e9 },
    ],
    images: {
      ...IMG,
      'img-script': { src: 'javascript:alert(1)', w: 10, h: 10 },
      'img-svg': { src: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', w: 10, h: 10 },
      'bad id': { src: PNG, w: 1, h: 1 },
    },
  });
  assert.deepEqual(kit.customPieces.map((p) => p.id), [good.id, 'custom-y']);
  const y = kit.customPieces[1];
  assert.ok(y.label.length <= 60);
  assert.equal(y.outline, 'rect');
  assert.ok(y.w <= 300);
  assert.deepEqual(Object.keys(kit.images), ['img-label01'], 'only png, jpeg and webp pictures with good ids');
  assert.deepEqual(Object.keys(kit.customPieces[0].stickers), ['front'], 'a sticker without its picture is dropped');
  assert.equal(kit.customPieces[0].stickers.front.zoom, 1.5);
  assert.ok(CATALOG[good.id], 'opening the kit registers its pieces');
  assert.ok(sanitizeKit({ customPieces: Array.from({ length: MAX_CUSTOM_PIECES + 5 }, () => newCustomPiece('block')) }).customPieces.length === MAX_CUSTOM_PIECES);
});

test('a kit with a piece of a custom type it no longer has warns instead of failing', () => {
  syncCustomPieces([]);
  const kit = defaultKit();
  kit.items = [{ type: 'custom-gone', x: 0, y: 0 }];
  const c = compileKit(kit);
  assert.ok(c.warnings.some((w) => /custom-gone/.test(w.msg)));
  assert.deepEqual(c.stickers, []);
});

test('review fixes: opening a kit prunes other kits\' pieces; another kit never overwrites the open one\'s', async () => {
  const { normalizeKit: norm } = await import('../src/app/kitio.js');
  const a = newCustomPiece('block', { label: 'Mine' });
  syncCustomPieces([a]);
  norm({ ...defaultKit(), customPieces: [] });
  assert.equal(CATALOG[a.id], undefined, 'opening a kit without it takes it out of the catalogue');
  const b = newCustomPiece('block', { label: 'Open kit', w: 40 });
  syncCustomPieces([b]);
  // another kit (a thumbnail, a duplicate) with a different version of the same id
  syncCustomPieces([{ ...b, w: 90, label: 'Other kit' }], { prune: false });
  assert.equal(CATALOG[b.id].label, 'Open kit');
  syncCustomPieces([]);
});

test('review fixes: wall flats take a sticker on the front only; a round cut in several strips takes its wrap once glued', () => {
  assert.deepEqual(customFaces(newCustomPiece('flat', { placement: 'wall' })), ['front']);
  assert.deepEqual(customFaces(newCustomPiece('flat', { placement: 'floor', stand: 'up' })), ['front', 'back']);
  // a tall wide drum at 1:6 is too long to curl from one strip of card
  const drum = newCustomPiece('round', { label: 'Drum', w: 200, d: 200, h: 80 });
  drum.stickers = { side: { image: 'img-label01' } };
  const kit = kitWith(drum, {}, 'card110');
  kit.scale = 6;
  const c = compileKit(kit);
  const strips = c.parts.filter((p) => p.build?.role === 'strip');
  assert.ok(strips.length > 1, `${strips.length} strips`);
  assert.equal(c.stickers[0].part, null);
  assert.ok(c.groups.at(-1).steps.some((st) => /Once it is glued, stick S1 on the side/.test(st)));
});

test('review fixes: both outside faces of a laminated stack know their sticker', () => {
  const thin = newCustomPiece('block', { label: 'Coaster', w: 30, d: 30, h: 6 });
  thin.stickers = { top: { image: 'img-label01' }, bottom: { image: 'img-label01' } };
  const c = compileKit(kitWith(thin));
  assert.ok(c.parts.filter((p) => p.build?.role === 'layer').length >= 2);
  const ids = Object.fromEntries(c.stickers.map((s) => [s.face, s.id]));
  assert.ok(c.faces3d.some((f) => f.sticker === ids.top), 'top');
  assert.ok(c.faces3d.some((f) => f.backSticker === ids.bottom), 'bottom, on the back of the first layer');
});
