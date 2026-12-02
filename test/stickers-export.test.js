// The sticker sheet: a custom piece's pictures laid out on A4 or Letter
// sticker paper, as an SVG preview, a PDF to print at 100 % and cut by hand,
// and a print-then-cut layout for a Cricut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKit, syncCustomPieces, CATALOG } from '../src/catalog.js';
import { compileKit, sanitizeKit } from '../src/kit.js';
import { newCustomPiece } from '../src/pieces/custom.js';
import { PRINT_AREA } from '../src/export/printcut.js';
import { PAPERS, stickerSheets, stickerSheetSVG, stickerPDF, stickerImageRects, kitStickerFiles, STICKER_BLEED } from '../src/export/stickers.js';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAFAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooor5s+4P//Z';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function kitWithStickers({ faces = ['front', 'top', 'left'], size = { w: 40, d: 30, h: 25 }, scale = 12, image = 'img-photo' } = {}) {
  const kit = defaultKit();
  kit.scale = scale;
  const cp = newCustomPiece('block', { label: 'Tea crate', ...size });
  cp.stickers = Object.fromEntries(faces.map((f) => [f, { image, fit: 'fill' }]));
  kit.customPieces = [cp];
  kit.images = { 'img-photo': { src: JPEG, w: 800, h: 500 }, 'img-clear': { src: PNG, w: 1, h: 1 } };
  syncCustomPieces(kit.customPieces);
  kit.items = [...kit.items, { type: cp.id, params: { ...CATALOG[cp.id].defaults }, material: 'chip15', x: 10, y: 10 }];
  return kit;
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('stickers are laid out on the paper, none overlapping, all inside the printable margin', () => {
  const kit = kitWithStickers();
  const c = compileKit(kit);
  assert.equal(c.stickers.length, 3);
  for (const paper of Object.keys(PAPERS)) {
    const { sheets, oversize } = stickerSheets(c, { paper });
    assert.deepEqual(oversize, []);
    assert.equal(sheets.length, 1);
    const [W, H] = PAPERS[paper].size;
    const boxes = sheets[0].placements.map((pl) => ({ x: pl.x - STICKER_BLEED, y: pl.y - STICKER_BLEED, w: pl.sticker.w + 2 * STICKER_BLEED, h: pl.sticker.h + 2 * STICKER_BLEED }));
    assert.equal(boxes.length, 3);
    for (const b of boxes) assert.ok(b.x >= 10 && b.y >= 10 && b.x + b.w <= W - 10 && b.y + b.h <= H - 10, `${paper}: ${JSON.stringify(b)} inside`);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i], boxes[j]), 'no overlap');
  }
});

test('print then cut keeps every sticker inside the Cricut print area', () => {
  const c = compileKit(kitWithStickers());
  const { sheets } = stickerSheets(c, { paper: 'letter', mode: 'cricut' });
  for (const s of sheets) {
    assert.ok(Math.abs(s.w - PRINT_AREA.w) < 1e-6 && Math.abs(s.h - PRINT_AREA.h) < 1e-6);
    for (const pl of s.placements) assert.ok(pl.x >= 0 && pl.y >= 0 && pl.x + pl.sticker.w <= s.w && pl.y + pl.sticker.h <= s.h);
  }
});

test('a sticker bigger than the paper is reported, not lost', () => {
  // a 3 m wall at 1:6 is 50 cm across: no paper takes it
  const c = compileKit(kitWithStickers({ faces: ['front', 'top'], size: { w: 100, d: 20, h: 300 }, scale: 6 }));
  const { sheets, oversize } = stickerSheets(c, { paper: 'a4' });
  assert.deepEqual(oversize.map((s) => s.id), ['S1']);
  assert.equal(sheets.flatMap((s) => s.placements).length, 1);
});

test('many stickers spill onto more sheets', () => {
  const kit = kitWithStickers({ faces: ['front', 'back', 'left', 'right', 'top', 'bottom'], size: { w: 100, d: 100, h: 100 }, scale: 6 });
  const c = compileKit(kit);
  const { sheets } = stickerSheets(c, { paper: 'a4' });
  assert.ok(sheets.length >= 2, `${sheets.length} sheets`);
  assert.equal(sheets.flatMap((s) => s.placements).length, 6);
  sheets.forEach((s, i) => { assert.equal(s.index, i + 1); assert.equal(s.count, sheets.length); });
});

test('where the picture goes on its sticker: fill covers and crops, fit shows it whole, repeat tiles it', () => {
  const img = { w: 200, h: 100 };
  // fill a 10 × 10 sticker: scaled to 20 × 10, centred, so 5 mm hangs off each side
  assert.deepEqual(stickerImageRects({ w: 10, h: 10, fit: 'fill', zoom: 1, x: 0.5, y: 0.5 }, img), [{ x: -5, y: 0, w: 20, h: 10 }]);
  // pushed to the left edge
  assert.deepEqual(stickerImageRects({ w: 10, h: 10, fit: 'fill', zoom: 1, x: 0, y: 0.5 }, img), [{ x: 0, y: 0, w: 20, h: 10 }]);
  // fit: 10 × 5, centred top to bottom
  assert.deepEqual(stickerImageRects({ w: 10, h: 10, fit: 'fit', zoom: 1, x: 0.5, y: 0.5 }, img), [{ x: 0, y: 2.5, w: 10, h: 5 }]);
  const tiles = stickerImageRects({ w: 10, h: 10, fit: 'repeat', zoom: 1, x: 0.5, y: 0.5 }, img);
  assert.ok(tiles.length > 4, 'several tiles');
  const cover = (x, y) => tiles.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  for (const [x, y] of [[0, 0], [10, 0], [0, 10], [10, 10], [5, 5]]) assert.ok(cover(x, y), `tiles cover ${x},${y}`);
});

test('the sheet SVG clips each picture to its sticker, with a cut line and a label saying where it goes', () => {
  const kit = kitWithStickers({ faces: ['front'] });
  const c = compileKit(kit);
  const { sheets } = stickerSheets(c, { paper: 'a4' });
  const svg = stickerSheetSVG(sheets[0], kit.images, { title: 'Tea <crate>' });
  assert.match(svg, /^<svg[^>]*width="210mm" height="297mm" viewBox="0 0 210 297"/);
  assert.match(svg, /<clipPath id="s1">/);
  assert.ok(svg.includes(`href="${JPEG}"`), 'the picture is embedded');
  assert.match(svg, /S1 → [A-Z]+\d+ front/, 'the label names the sticker, its part and face');
  assert.match(svg, /class="cut"/);
  assert.match(svg, /50 mm/, 'a ruler to check the print scale');
  assert.ok(!svg.includes('<crate>'), 'text is escaped');
  // the print-then-cut version has no lines or labels: Design Space cuts round each sticker
  const cricut = stickerSheetSVG(stickerSheets(c, { mode: 'cricut' }).sheets[0], kit.images, { mode: 'cricut' });
  assert.ok(!/class="cut"/.test(cricut) && !/S1 →/.test(cricut));
});

test('the sticker PDF embeds the photos and draws a page per sheet at 100 %', () => {
  const kit = kitWithStickers();
  const c = compileKit(kit);
  const { sheets } = stickerSheets(c, { paper: 'letter' });
  const bytes = stickerPDF(sheets, kit.images, { title: 'Tea crate' });
  const text = new TextDecoder('latin1').decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /\/Subtype \/Image \/Width 8 \/Height 5 .*\/Filter \/DCTDecode/);
  assert.match(text, /\/XObject << \/Im1 \d+ 0 R >>/);
  assert.match(text, /\/MediaBox \[0 0 612(\.0+)? 792(\.0+)?\]/, 'US Letter is 8.5 × 11 in');
  assert.match(text, /\/Im1 Do/);
  assert.match(text, /\(S1 \S+ [A-Z]+\d+ front\)/);
  // a PNG (a cutout's see-through picture) isn't embedded raw: the app gives a JPEG copy
  const png = kitWithStickers({ faces: ['front'], image: 'img-clear' });
  const pc = compileKit(png);
  const skipped = stickerPDF(stickerSheets(pc).sheets, png.images);
  assert.ok(!new TextDecoder('latin1').decode(skipped).includes('/DCTDecode'));
  const given = stickerPDF(stickerSheets(pc).sheets, { ...png.images, 'img-clear': { src: JPEG, w: 8, h: 5 } });
  assert.ok(new TextDecoder('latin1').decode(given).includes('/DCTDecode'));
});

test('the kit zip gets a stickers folder only when the kit has stickers', () => {
  const none = defaultKit();
  assert.deepEqual(kitStickerFiles(compileKit(none), none), []);
  const kit = kitWithStickers();
  kit.stickerPaper = 'letter';
  const files = kitStickerFiles(compileKit(kit), kit);
  const names = files.map((f) => f.name);
  assert.ok(names.includes('stickers/stickers-letter.pdf'), names.join(', '));
  assert.ok(names.includes('stickers/README.txt'));
  assert.ok(names.some((n) => /^stickers\/print-then-cut-1\.svg$/.test(n)));
  const readme = files.find((f) => f.name === 'stickers/README.txt').data;
  assert.match(readme, /100 ?%/);
  assert.match(readme, /S1/);
});

test('the sticker paper a kit remembers is A4 or Letter', () => {
  assert.equal(sanitizeKit({ stickerPaper: 'letter' }).stickerPaper, 'letter');
  assert.equal(sanitizeKit({ stickerPaper: 'tabloid' }).stickerPaper, 'a4');
});

test('review fixes: PDF labels spell the arrow, and JPEG size is found past fill bytes', async () => {
  const kit = kitWithStickers({ faces: ['front'] });
  const text = new TextDecoder('latin1').decode(stickerPDF(stickerSheets(compileKit(kit)).sheets, kit.images));
  assert.match(text, /\(S1 -> [A-Z]+\d+ front\)/);
  const { jpegInfo } = await import('../src/export/stickers.js');
  // SOI, a restart marker, fill bytes, then SOF0 for a 3 × 2 RGB picture
  const bin = String.fromCharCode(0xff, 0xd8, 0xff, 0xd0, 0xff, 0xff, 0xff, 0xc0, 0, 17, 8, 0, 2, 0, 3, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
  assert.deepEqual(jpegInfo(bin), { w: 3, h: 2, comps: 3 });
});
