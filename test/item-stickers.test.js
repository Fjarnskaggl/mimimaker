// Stickers on catalogue pieces: a picture on a face of any piece in the room
// (a fridge door, a book cover, a sofa's back), printed on the sticker sheet,
// drawn in 3D and kept with the kit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit } from '../src/catalog.js';
import { compileKit, kitInputProblems, sanitizeKit } from '../src/kit.js';
import { renderScene, stickerSurfaces } from '../src/preview3d.js';
import { usedImages, STICKER_INSET, MAX_ITEM_STICKERS } from '../src/pieces/custom.js';
import { faceSticker } from '../src/stickerface.js';
import { stickerSheets } from '../src/export/stickers.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const IMAGES = { 'img-label01': { src: PNG, w: 800, h: 500 } };
const sticker = (image = 'img-label01') => ({ image, fit: 'fill', zoom: 1, x: 0.5, y: 0.5 });

function kitWith(type, stickers, extra = {}) {
  const def = CATALOG[type];
  const kit = defaultKit();
  kit.openings = [];
  kit.lighting = { ...(kit.lighting || {}), enabled: false, leds: [] };
  kit.images = { ...IMAGES };
  const mat = kit.materials.find((m) => m.kind === (def.mat === 'fabric' ? 'fabric' : def.mat || 'board')) || kit.materials[0];
  kit.items = [{ type, params: { ...def.defaults }, material: mat.id, x: 20, y: 20, rot: 0, wall: 'back', pos: 100, elev: 120, ...(stickers ? { stickers } : {}), ...extra }];
  return kit;
}

test('every catalogue piece lists the faces a sticker can go on', () => {
  const c = compileKit(kitWith('fridge'));
  const faces = c.stickerFaces[0];
  assert.ok(Array.isArray(faces) && faces.length >= 4, JSON.stringify(faces));
  const front = faces.find((f) => f.key === '0:front');
  assert.ok(front, 'the fridge front is offered');
  assert.equal(front.label, 'Front', 'a one-part piece names its faces plainly');
  // a piece of several parts names the part too
  const sofa = compileKit(kitWith('sofa')).stickerFaces[0];
  assert.ok(sofa.some((f) => /^Back · /.test(f.label)), sofa.map((f) => f.label).join(', '));
  assert.equal(new Set(sofa.map((f) => f.label)).size, sofa.length, 'no two faces share a name');
});

test('a sticker on a fridge front is printed, tied to its part, and drawn on that face', () => {
  const kit = kitWith('fridge', { '0:front': sticker() });
  const c = compileKit(kit);
  assert.equal(c.stickers.length, 1);
  const [s] = c.stickers;
  assert.equal(s.item, 0);
  assert.equal(s.face, 'front');
  assert.ok(s.w > 5 && s.h > 5 && s.polys[0].length >= 4, JSON.stringify({ w: s.w, h: s.h }));
  assert.ok(c.parts.some((p) => p.id === s.part), 'it goes on a cut part');
  assert.ok(c.faces3d.some((f) => f.sticker === s.id || f.backSticker === s.id), 'its face is tagged');
  assert.ok(c.groups.some((g) => g.steps.some((st) => st.includes(s.id))), 'the build steps say where it goes');
  assert.ok(renderScene(c.faces3d, { stickers: c.stickers, images: kit.images }).includes('class="sticker"'), 'drawn in 3D');
  const surf = stickerSurfaces(c.faces3d, c.stickers, kit.images);
  assert.equal(surf.length, 1);
  // the sticker fits its face, a hair inside its edges
  assert.ok(Math.abs(surf[0].fr.w - (s.w + 2 * STICKER_INSET)) < 0.01 && Math.abs(surf[0].fr.h - (s.h + 2 * STICKER_INSET)) < 0.01, JSON.stringify(surf[0].fr));
  assert.equal(stickerSheets(c).sheets.length, 1, 'it is on the sticker sheet');
});

test('every face every catalogue piece offers takes a sticker', () => {
  for (const type of Object.keys(CATALOG)) {
    if (CATALOG[type].custom) continue;
    const faces = compileKit(kitWith(type)).stickerFaces[0] || [];
    if (!faces.length) continue;
    const stickers = Object.fromEntries(faces.map((f) => [f.key, sticker()]));
    const c = compileKit(kitWith(type, stickers));
    assert.equal(c.stickers.length, faces.length, `${type}: ${faces.length} faces, ${c.stickers.length} stickers`);
    for (const s of c.stickers) assert.ok(s.w > 0.5 && s.h > 0.5 && s.polys.every((p) => p.every(([x, y]) => x >= -1e-6 && y >= -1e-6 && x <= s.w + 1e-6 && y <= s.h + 1e-6)), `${type} ${s.face}: outline inside its sticker`);
    assert.equal(stickerSurfaces(c.faces3d, c.stickers, IMAGES).length >= faces.length, true, `${type}: each drawn in Realistic 3D`);
  }
});

test('a sticker whose face is gone is left off with a note, not an error', () => {
  const c = compileKit(kitWith('fridge', { '7:front': sticker() }));
  assert.equal(c.stickers.length, 0);
  assert.ok(c.warnings.some((w) => w.level === 'info' && /sticker/i.test(w.msg)), JSON.stringify(c.warnings));
});

test('a piece\'s stickers are cleaned with the kit, and their pictures are kept', () => {
  const kit = kitWith('fridge', { '0:front': sticker(), '0:top': sticker('img-nothere'), 'front': sticker(), '0:left': { image: 'img-label01', fit: 'odd', zoom: 99 } });
  const problems = kitInputProblems(kit);
  assert.ok(problems.some((p) => /stickers/.test(p)), problems.join('; '));
  const clean = sanitizeKit(structuredClone(kit));
  assert.deepEqual(Object.keys(clean.items[0].stickers).sort(), ['0:front', '0:left']);
  assert.equal(clean.items[0].stickers['0:left'].fit, 'fill');
  assert.equal(clean.items[0].stickers['0:left'].zoom, 8);
  // a clean kit stays as it is
  const ok = kitWith('fridge', { '0:front': sticker() });
  assert.deepEqual(kitInputProblems(ok), []);
  // the pictures a piece in the room shows count as used
  assert.deepEqual(Object.keys(usedImages([], { ...IMAGES, 'img-spare': IMAGES['img-label01'] }, ok.items)), ['img-label01']);
});

test('a piece can have a sticker on every face it offers, even at its biggest', () => {
  for (const type of Object.keys(CATALOG)) {
    const def = CATALOG[type];
    if (def.custom) continue;
    const kit = kitWith(type);
    for (const p of def.params) if (p.type !== 'select' && p.max != null && p.unit !== 'cm') kit.items[0].params[p.key] = p.max;
    const faces = compileKit(kit).stickerFaces[0] || [];
    assert.ok(faces.length <= MAX_ITEM_STICKERS, `${type}: ${faces.length} faces, ${MAX_ITEM_STICKERS} stickers kept`);
  }
});

test('a face with a notch keeps its notch: the sticker isn\'t stretched over it', () => {
  // an L-shaped wall facing -y: 40 wide, 30 tall, with a 25 × 18 bite out of its top right
  const L = [[0, 0, 0], [40, 0, 0], [40, 0, 12], [15, 0, 12], [15, 0, 30], [0, 0, 30]];
  const s = faceSticker([{ polys: [L], n: [0, -1, 0] }]);
  const area = (pts) => Math.abs(pts.reduce((t, p, i) => { const q = pts[(i + 1) % pts.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  assert.ok(area(s.polys[0]) < 0.75 * s.w * s.h, `sticker area ${area(s.polys[0])} of ${s.w * s.h}`);
  // finger-joint teeth along an edge are smoothed into a straight edge
  const teeth = [[0, 0, 0], [40, 0, 0], [40, 0, 30]];
  for (let x = 40; x > 0; x -= 4) teeth.push([x, 0, 30], [x - 2, 0, 30], [x - 2, 0, 28.5], [x - 4, 0, 28.5]);
  teeth.push([0, 0, 30]);
  const t = faceSticker([{ polys: [teeth], n: [0, -1, 0] }]);
  assert.ok(t.polys[0].length <= 6, `${t.polys[0].length} points`);
});
