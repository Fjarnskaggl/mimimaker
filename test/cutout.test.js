// The Cutout shape: a flat piece whose outline is traced round a picture's
// see-through background, with the picture as its front sticker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, syncCustomPieces } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { attachmentReport, narrowestStrip } from '../src/build/attach.js';
import { minJointFeature } from '../src/box.js';
import { validatePiece } from '../src/pieces/schema.js';
import { DEFAULT_MATERIALS } from '../src/materials.js';
import { stickerImageRects } from '../src/export/stickers.js';
import { renderScene } from '../src/preview3d.js';
import {
  CUSTOM_SHAPES, newCustomPiece, customPieceDef, customFaces, cleanCustomPieces, usedImages, traceAlpha, customNet,
} from '../src/pieces/custom.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const IMAGES = { 'img-cat01': { src: PNG, w: 400, h: 400 } };

/** An alpha mask (0–255) of w × h with `inside(x, y)` opaque. */
function mask(w, h, inside) {
  const a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = inside(x + 0.5, y + 0.5) ? 255 : 0;
  return a;
}
const disc = (w, h, cx, cy, r) => mask(w, h, (x, y) => Math.hypot(x - cx, y - cy) <= r);
const area = (pts) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

test('the builder has a Cutout shape', () => {
  assert.ok(CUSTOM_SHAPES.includes('cutout'));
});

test('traceAlpha follows a picture\'s outline: a disc traces to a round outline filling its frame', () => {
  const t = traceAlpha(disc(80, 80, 40, 40, 30), 80, 80);
  assert.ok(t.pts.length >= 8 && t.pts.length <= 200, `${t.pts.length} points`);
  for (const [u, v] of t.pts) assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1);
  // a circle fills π/4 of its square
  assert.ok(Math.abs(area(t.pts) - Math.PI / 4) < 0.06, `area ${area(t.pts)}`);
  // the frame is the disc (with its margin) inside the picture, as fractions
  const [x0, y0, x1, y1] = t.crop;
  assert.ok(x0 > 0.05 && x0 < 0.15 && x1 > 0.85 && x1 < 0.95 && y0 > 0.05 && y1 < 0.95, `crop ${t.crop}`);
});

test('traceAlpha fills holes, keeps the biggest island, and gives up on a blank picture', () => {
  const ring = mask(80, 80, (x, y) => { const r = Math.hypot(x - 40, y - 40); return r <= 30 && r >= 12; });
  const t = traceAlpha(ring, 80, 80);
  assert.ok(Math.abs(area(t.pts) - Math.PI / 4) < 0.06, 'the hole is filled');
  const two = mask(100, 60, (x, y) => Math.hypot(x - 30, y - 30) <= 20 || Math.hypot(x - 85, y - 30) <= 5);
  const k = traceAlpha(two, 100, 60);
  assert.ok(k.crop[2] < 0.65, 'the small island is left off');
  assert.equal(traceAlpha(new Uint8Array(40 * 40), 40, 40), null);
});

test('a traced foot gives a standing cutout a flat bottom across its middle for the tab', () => {
  const t = traceAlpha(disc(80, 80, 40, 36, 28), 80, 80, { foot: true });
  const bottom = t.pts.filter(([, v]) => v === 0).map(([u]) => u);
  assert.ok(bottom.some((u) => u <= 0.25 + 1e-9) && bottom.some((u) => u >= 0.75 - 1e-9), `bottom edge ${bottom}`);
});

test('every cutout variant is valid piece data, held together and stands up in every board and card', () => {
  const mats = DEFAULT_MATERIALS.filter((m) => m.kind === 'board' || (m.kind === 'card' && m.id !== 'acetate'));
  for (const v of [{ placement: 'wall' }, { placement: 'floor', stand: 'up' }, { placement: 'floor', stand: 'lie' }]) {
    const cp = newCustomPiece('cutout', { ...v, label: 'Cat', image: 'img-cat01' });
    assert.deepEqual(validatePiece(customPieceDef(cp)), [], JSON.stringify(v));
    assert.deepEqual(customFaces(cp), v.placement === 'wall' ? ['front'] : ['front', 'back']);
    assert.equal(cp.stickers.front.image, 'img-cat01', 'its picture is its front sticker');
    syncCustomPieces([cp]);
    const def = CATALOG[cp.id];
    for (const m of mats) {
      const kit = defaultKit();
      kit.openings = [];
      kit.lighting = { ...(kit.lighting || {}), enabled: false, leds: [] };
      kit.customPieces = [cp];
      kit.images = { ...IMAGES };
      kit.items = [{ type: cp.id, params: { ...def.defaults }, material: m.id, x: 20, y: 20, rot: 0, wall: 'back', pos: 100, elev: 120 }];
      const c = compileKit(kit);
      const [r] = attachmentReport(kit, c);
      const where = `${JSON.stringify(v)} in ${m.id}`;
      assert.ok(c.parts.length > 0, where);
      assert.deepEqual(r.floating.map((p) => p.name), [], `${where}: floats`);
      assert.deepEqual(r.crossings, [], `${where}: crossings`);
      for (const p of c.parts) assert.ok(narrowestStrip(p.polys) >= minJointFeature(c.machine, m) - 1e-6, `${where}: ${p.name} too thin`);
      const s = c.stickers.find((x) => x.face === 'front');
      assert.ok(s, `${where}: front sticker`);
      assert.ok(s.polys[0].length > 8, 'the sticker is cut round the outline');
      assert.ok(renderScene(c.faces3d, { stickers: c.stickers, images: kit.images }).includes('class="sticker"'), `${where}: drawn in 3D`);
    }
  }
});

test('a cutout keeps its outline and picture through cleaning, and its picture counts as used', () => {
  const cp = newCustomPiece('cutout', { label: 'Cat', image: 'img-cat01', trace: traceAlpha(disc(60, 60, 30, 30, 20), 60, 60) });
  const [back] = cleanCustomPieces(JSON.parse(JSON.stringify([cp])), IMAGES);
  assert.deepEqual(back.trace, cp.trace);
  assert.equal(back.image, 'img-cat01');
  assert.deepEqual(Object.keys(usedImages([back], IMAGES)), ['img-cat01']);
  // junk outlines are refused and the cutout falls back to its picture's frame
  const bad = [];
  const [junk] = cleanCustomPieces([{ ...cp, trace: { pts: [[0, 0], [2, 'x']], crop: [0, 0, 1, 1] } }], IMAGES, (k) => bad.push(k));
  assert.ok(bad.some((k) => /trace/.test(k)));
  assert.equal(junk.trace, undefined);
  assert.deepEqual(validatePiece(customPieceDef(junk)), []);
  assert.equal(customNet(junk).faces.length, customFaces(junk).length);
});

test('a sticker cropped to the traced frame lines that part of the picture up with the face', () => {
  const s = { fit: 'fill', zoom: 1, x: 0.5, y: 0.5, crop: [0.1, 0.2, 0.9, 0.8], w: 80, h: 60 };
  const [r] = stickerImageRects(s, { w: 400, h: 400 });
  // the crop's 80 % × 60 % of the picture covers the 80 × 60 sticker
  assert.ok(Math.abs(r.w - 100) < 1e-9 && Math.abs(r.h - 100) < 1e-9, JSON.stringify(r));
  assert.ok(Math.abs(r.x + 10) < 1e-9 && Math.abs(r.y + 20) < 1e-9, JSON.stringify(r));
});

test('a cutout keeps its picture\'s proportions: its width sets its height, at any scale', async () => {
  const { stickerShape, customSizeKeys } = await import('../src/pieces/custom.js');
  for (const v of [{ placement: 'wall' }, { placement: 'floor', stand: 'up' }, { placement: 'floor', stand: 'lie' }]) {
    const cp = newCustomPiece('cutout', { ...v, image: 'img-cat01' });
    assert.ok(!customSizeKeys(cp).includes(v.stand === 'lie' ? 'd' : 'h'), `${JSON.stringify(v)}: no separate height to stretch it`);
    for (const wmm of [12, 33, 120]) {
      const s = stickerShape(cp, 'front', { w: wmm, d: 4, h: 5 }, { t: 1.5, mf: 3 });
      const ratio = (s.h + 0.6) / (s.w + 0.6);
      assert.ok(Math.abs(ratio - cp.trace.aspect) < 0.03 || wmm < 4 * 3, `${JSON.stringify(v)} at ${wmm} mm: ${ratio} vs ${cp.trace.aspect}`);
    }
  }
});
