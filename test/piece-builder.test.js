// The piece builder's model helpers: which pictures a kit still uses, stable
// picture ids, the unfolded net the Stickers tab draws, and undo steps that
// don't carry the pictures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newCustomPiece, usedImages, imageIdFor, customNet, customFaces, withoutImages } from '../src/pieces/custom.js';
import { createHistory } from '../src/app/history.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const JPG = 'data:image/jpeg;base64,/9j/4AAQ';

test('usedImages keeps only the pictures some custom piece has a sticker of', () => {
  const a = newCustomPiece('block');
  a.stickers.front = { image: 'img-a', fit: 'fill', zoom: 1, x: 0.5, y: 0.5 };
  const b = newCustomPiece('flat');
  b.stickers.front = { image: 'img-b', fit: 'fit', zoom: 1, x: 0.5, y: 0.5 };
  const pool = { 'img-a': { src: PNG, w: 1, h: 1 }, 'img-b': { src: JPG, w: 2, h: 2 }, 'img-c': { src: PNG, w: 3, h: 3 } };
  assert.deepEqual(Object.keys(usedImages([a, b], pool)).sort(), ['img-a', 'img-b']);
  assert.deepEqual(usedImages([], pool), {});
  // a sticker whose picture isn't in the pool is skipped, not invented
  assert.deepEqual(Object.keys(usedImages([a], {})), []);
});

test('imageIdFor gives the same id for the same picture and a different one for another', () => {
  const id = imageIdFor(PNG);
  assert.match(id, /^img-[a-z0-9]{1,40}$/);
  assert.equal(imageIdFor(PNG), id);
  assert.notEqual(imageIdFor(JPG), id);
  assert.notEqual(imageIdFor(PNG + 'A'), id);
});

test('customNet lays out every face of a piece once, side by side without overlaps', () => {
  for (const cp of [newCustomPiece('block'), newCustomPiece('round'), newCustomPiece('flat'), newCustomPiece('flat', { placement: 'floor' }), newCustomPiece('flat', { placement: 'floor', stand: 'lie' })]) {
    const net = customNet(cp);
    assert.deepEqual(net.faces.map((f) => f.face).sort(), customFaces(cp).slice().sort(), `${cp.shape} net faces`);
    for (const f of net.faces) {
      assert.ok(f.w > 0 && f.h > 0, `${cp.shape} ${f.face} has a size`);
      assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.w <= net.w + 1e-9 && f.y + f.h <= net.h + 1e-9, `${cp.shape} ${f.face} inside the net`);
    }
    for (const f of net.faces) for (const g of net.faces) {
      if (f === g) continue;
      const overlap = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x) > 1e-9 && Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y) > 1e-9;
      assert.ok(!overlap, `${cp.shape}: ${f.face} and ${g.face} don't overlap`);
    }
  }
  // a block's front is width × height, its side depth × height, its top width × depth
  const box = newCustomPiece('block', { w: 40, d: 30, h: 25 });
  const at = Object.fromEntries(customNet(box).faces.map((f) => [f.face, f]));
  assert.deepEqual([at.front.w, at.front.h], [40, 25]);
  assert.deepEqual([at.left.w, at.left.h], [30, 25]);
  assert.deepEqual([at.top.w, at.top.h], [40, 30]);
  // a round piece's side is unrolled: about π × its width for a circle
  const tin = newCustomPiece('round', { w: 20, d: 20, h: 25 });
  const side = customNet(tin).faces.find((f) => f.face === 'side');
  assert.ok(Math.abs(side.w - Math.PI * 20) < 0.5, `side unrolls to ${side.w}`);
});

test('withoutImages drops the pictures and nothing else', () => {
  const kit = { name: 'Room', images: { 'img-a': { src: PNG, w: 1, h: 1 } }, customPieces: [] };
  const out = withoutImages(kit);
  assert.equal(out.images, undefined);
  assert.equal(out.name, 'Room');
  assert.ok(kit.images, 'the kit itself keeps them');
});

test('undo steps are recorded with the serializer the app gives, so pictures are not copied per step', () => {
  const kit = { n: 1, images: { 'img-a': { src: PNG, w: 1, h: 1 } } };
  const seen = [];
  const hist = createHistory({ getKit: () => kit, apply: (s) => seen.push(s), toast: () => ({}), serialize: (k) => JSON.stringify(withoutImages(k)) });
  hist.commitNow();
  kit.n = 2;
  hist.commitNow();
  hist.undo();
  assert.equal(seen.length, 1);
  assert.deepEqual(JSON.parse(seen[0]), { n: 1 });
});
