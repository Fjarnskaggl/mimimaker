// Stickers on the 3D preview: a custom piece's pictures drawn on its faces,
// each picture embedded once however many faces show it, clipped to the face.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, syncCustomPieces } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { renderScene } from '../src/preview3d.js';
import { newCustomPiece } from '../src/pieces/custom.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const IMAGES = { 'img-label01': { src: PNG, w: 800, h: 500 } };

function scene(cp, opts = {}, rot = 0) {
  const kit = defaultKit();
  kit.openings = [];
  kit.lighting = { ...(kit.lighting || {}), enabled: false, leds: [] };
  kit.customPieces = [cp];
  kit.images = { ...IMAGES };
  syncCustomPieces(kit.customPieces);
  const def = CATALOG[cp.id];
  kit.items = [{ type: cp.id, params: { ...def.defaults }, material: def.mat === 'card' ? 'card110' : 'chip15', x: 20, y: 20, rot, wall: 'back', pos: 100, elev: 120 }];
  const c = compileKit(kit);
  return { c, svg: renderScene(c.faces3d, { ...opts, stickers: c.stickers, images: kit.images }), images: kit.images };
}
const count = (s, re) => (s.match(re) || []).length;
const sticker = (image = 'img-label01', fit = 'fill') => ({ image, fit, zoom: 1, x: 0.5, y: 0.5 });

test('a block with a sticker on its front shows the picture on that face, embedded once', () => {
  const cp = newCustomPiece('block');
  cp.stickers.front = sticker();
  cp.stickers.top = sticker();
  const { c, svg } = scene(cp);
  assert.equal(c.stickers.length, 2);
  assert.equal(count(svg, /data:image\/png/g), 1, 'the picture is in the SVG once');
  assert.ok(count(svg, /<use [^>]*class="sticker"/g) >= 2, 'both faces in view show it');
  assert.ok(count(svg, /<clipPath/g) >= 2, 'clipped to each face');
  // without the stickers the scene is as before
  assert.equal(count(renderScene(c.faces3d), /<image/g), 0);
});

test('a round piece shows its side sticker unrolled round the faces in view', () => {
  const cp = newCustomPiece('round');
  cp.stickers.side = sticker('img-label01', 'repeat');
  const { svg } = scene(cp);
  assert.equal(count(svg, /data:image\/png/g), 1);
  assert.ok(count(svg, /<use [^>]*class="sticker"/g) > 5, 'each visible strip of the side shows its part of the picture');
});

test('stickers on faces turned away from the camera are not drawn', () => {
  const cp = newCustomPiece('block');
  cp.stickers.back = sticker();
  const { svg } = scene(cp, { yaw: -32, pitch: 26 });
  assert.equal(count(svg, /<use [^>]*class="sticker"/g), 0, 'the back of the block is out of view');
});

test('two renders on one page never share clip ids', () => {
  const cp = newCustomPiece('block');
  cp.stickers.front = sticker();
  const a = scene(cp).svg, b = scene(cp).svg;
  const ids = (s) => [...s.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids(a).length);
  assert.ok(!ids(a).some((id) => ids(b).includes(id)));
});

test('stickerSurfaces gives the Realistic 3D view each sticker\'s faces with their frames', async () => {
  const { stickerSurfaces } = await import('../src/preview3d.js');
  const box = newCustomPiece('block');
  box.stickers.front = sticker();
  box.stickers.back = sticker();
  let { c } = scene(box);
  let surf = stickerSurfaces(c.faces3d, c.stickers, IMAGES);
  assert.deepEqual([...new Set(surf.map((s) => s.id))].sort(), c.stickers.map((s) => s.id).sort(), 'every sticker has a surface');
  for (const s of surf) {
    assert.ok(s.rings[0].length >= 3 && s.fr.w > 0 && s.fr.h > 0);
    // the surface lies in its frame's plane, facing the way the sticker does
    const d = (p) => p[0] * s.n[0] + p[1] * s.n[1] + p[2] * s.n[2];
    for (const p of s.rings[0]) assert.ok(Math.abs(d(p) - d(s.rings[0][0])) < 1e-6);
  }
  // a stacked round piece's side: one strip per edge of its outline, round the side
  const tin = newCustomPiece('round');
  tin.stickers.side = sticker();
  ({ c } = scene(tin));
  surf = stickerSurfaces(c.faces3d, c.stickers, IMAGES);
  assert.ok(surf.length >= 40, `${surf.length} side strips`);
  const total = surf[0].fr.w;
  const covered = surf.reduce((t, s) => t + (s.fr.to - s.fr.from), 0);
  assert.ok(Math.abs(covered - total) < 1e-6, 'the strips cover the side once');
  assert.deepEqual(stickerSurfaces(c.faces3d, [], IMAGES), []);
});

test('a turned piece\'s top sticker still covers its whole top', async () => {
  const { stickerSurfaces } = await import('../src/preview3d.js');
  const box = newCustomPiece('block', { w: 40, d: 30, h: 25 });
  box.stickers.top = sticker();
  for (const rot of [0, 90]) {
    const { c } = scene(box, {}, rot);
    const [s] = stickerSurfaces(c.faces3d, c.stickers, IMAGES);
    const span = (a) => { const k = s.rings[0].map((p) => p[0] * a[0] + p[1] * a[1] + p[2] * a[2]); return Math.max(...k) - Math.min(...k); };
    assert.ok(Math.abs(s.fr.h - span(s.fr.v)) < 1e-6 && Math.abs(s.fr.w - span(s.fr.u)) < 1e-6, `rot ${rot}: frame ${s.fr.w} × ${s.fr.h}`);
  }
});
