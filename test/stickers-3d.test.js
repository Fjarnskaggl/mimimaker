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

function scene(cp, opts = {}) {
  const kit = defaultKit();
  kit.openings = [];
  kit.lighting = { ...(kit.lighting || {}), enabled: false, leds: [] };
  kit.customPieces = [cp];
  kit.images = { ...IMAGES };
  syncCustomPieces(kit.customPieces);
  const def = CATALOG[cp.id];
  kit.items = [{ type: cp.id, params: { ...def.defaults }, material: def.mat === 'card' ? 'card110' : 'chip15', x: 20, y: 20, rot: 0, wall: 'back', pos: 100, elev: 120 }];
  const c = compileKit(kit);
  return { c, svg: renderScene(c.faces3d, { ...opts, stickers: c.stickers, images: kit.images }) };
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
