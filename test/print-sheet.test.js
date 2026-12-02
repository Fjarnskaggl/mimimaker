// The print sheet (kit printouts, PR 3): everything the kit prints rather
// than cuts plain (wallpaper, floors, the picture in a frame, paper handles,
// book spines for each shelf, stickers) on one sheet coded like the cut
// sheets. Its letter follows the last cut sheet; parts keep their own code,
// and what is only printed (book spines) is numbered on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKit, syncCustomPieces, CATALOG } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { sheetLetter, codeParts } from '../src/codes.js';
import { newCustomPiece } from '../src/pieces/custom.js';
import { buildSteps } from '../src/build/steps.js';
import { piecePages, printLines } from '../src/build/pages.js';
import { guideHTML } from '../src/guide.js';
import { guidePDF } from '../src/build/pdfguide.js';
import { pdfString } from '../src/export/pdf.js';
import { PAPERS } from '../src/export/stickers.js';
import { PRINT_AREA } from '../src/export/printcut.js';
import { printItems, printSheetLayout, printPageSVG, printSheetPDF, kitPrintSheetFiles, printItemSVG } from '../src/export/printsheet.js';
import { zipFileList } from '../src/export/bundle.js';

const kit = defaultKit();
const c = compileKit(kit);
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAFAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooor5s+4P//Z';

function withStickers() {
  const k = defaultKit();
  const cp = newCustomPiece('block', { label: 'Tea crate', w: 40, d: 30, h: 25 });
  cp.stickers = { front: { image: 'img', fit: 'fill' }, top: { image: 'img', fit: 'fill' } };
  k.customPieces = [cp];
  k.images = { img: { src: JPEG, w: 800, h: 500 } };
  syncCustomPieces(k.customPieces);
  k.items = [...k.items, { type: cp.id, params: { ...CATALOG[cp.id].defaults }, material: 'chip15', x: 10, y: 10 }];
  return k;
}
const overlaps = (a, b) => a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;

test('the print sheet takes the letter after the last cut sheet, and book spines are numbered on it', () => {
  assert.equal(c.printLetter, sheetLetter(c.sheets.length));
  assert.ok(!c.sheets.some((s) => s.letter === c.printLetter));
  assert.deepEqual(c.prints.map((p) => p.code), c.prints.map((_, i) => `${c.printLetter}${i + 1}`));
  // recoding after nesting moves the letter with the sheets
  const c2 = compileKit(kit);
  c2.sheets = c2.sheets.slice(0, -1);
  codeParts(c2);
  assert.equal(c2.printLetter, sheetLetter(c2.sheets.length));
  assert.equal(c2.prints[0].code, `${c2.printLetter}1`);
});

test('a bookshelf gets one strip of book spines per shelf, as wide as the shelf and as tall as a real book', () => {
  const shelf = kit.items.find((it) => it.type === 'bookshelf');
  const spines = c.prints.filter((p) => p.kind === 'spines' && p.group === 'Bookshelf');
  assert.equal(spines.length, (shelf.params?.shelves ?? CATALOG.bookshelf.defaults.shelves) + 1, 'one per opening, the top one too');
  const t = c.usedMats.find((m) => m.id === c.parts.find((p) => p.group === 'Bookshelf').material).thickness;
  const inner = (shelf.params?.w ?? CATALOG.bookshelf.defaults.w) * 10 / kit.scale - 2 * t;
  for (const s of spines) {
    assert.ok(s.w < inner && s.w > inner - 1, `${s.code} fits between the sides`);
    assert.ok(s.h <= 250 / kit.scale + 1e-9, `${s.code} is a book's height`);
  }
  // a cabinet's shelves aren't for books
  const k2 = defaultKit();
  k2.items = [{ type: 'cabinet', params: { ...CATALOG.cabinet.defaults }, material: 'bass16', x: 50, y: 50 }];
  assert.deepEqual(compileKit(k2).prints, []);
  const steps = buildSteps(kit, c);
  const add = steps.find((s) => s.title === 'Add the book spines');
  assert.ok(add && add.group === 'Bookshelf');
  for (const s of spines) assert.ok(add.text[0].includes(s.code), s.code);
  assert.ok(steps.findIndex((s) => s === add) < steps.findIndex((s) => s.kind === 'place' && s.group === 'Bookshelf'), 'before the bookshelf goes in the room');
});

test('painted card parts (the picture, paper handles) and the patterned walls and floor are on it under their own codes', () => {
  const items = printItems(kit, c);
  const codes = items.map((it) => it.code);
  const picture = c.parts.find((p) => p.name === 'Picture');
  const handle = c.parts.find((p) => /^Handle/.test(p.name));
  assert.ok(codes.includes(picture.code) && codes.includes(handle.code));
  assert.equal(items.find((it) => it.code === picture.code).look.id, 'picture');
  assert.equal(items.find((it) => it.code === handle.code).look.id, 'brass');
  for (const p of c.parts.filter((x) => x.print)) assert.ok(codes.includes(p.code), `${p.code} ${p.name}`);
  assert.ok(!items.some((it) => it.group === 'Armchair'), 'plain chipboard furniture is not printed');
  const steps = buildSteps(kit, c).flatMap((s) => s.text).join(' ');
  assert.match(steps, new RegExp(`${handle.code}\\b[^.]*on print sheet ${c.printLetter}`));
  assert.match(steps, new RegExp(`${picture.code} is on print sheet ${c.printLetter}`));
});

test('the layout keeps everything on the paper, nothing overlapping, small things first and stickers on pages of their own', () => {
  const k = withStickers();
  const ck = compileKit(k);
  for (const paper of Object.keys(PAPERS)) {
    const { pages, oversize } = printSheetLayout(k, ck, { paper });
    assert.deepEqual(oversize, []);
    const [W, H] = PAPERS[paper].size;
    const placed = pages.flatMap((pg) => pg.placements.map((pl) => pl.item.code));
    for (const it of printItems(k, ck)) assert.ok(placed.some((code) => code === it.code || code.startsWith(it.code) && /^[a-z]+$/.test(code.slice(it.code.length))), `${it.code} placed`);
    for (const pg of pages) {
      assert.equal(pg.letter, ck.printLetter);
      const boxes = pg.placements.map((pl) => ({ x: pl.x - 1, y: pl.y - 1, w: pl.w + 2, h: pl.h + 2 + 6.5 }));
      for (const b of boxes) assert.ok(b.x >= 10 - 1e-9 && b.y >= 25 - 1e-9 && b.x + b.w <= W - 10 + 1e-9 && b.y + b.h <= H - 19 + 1e-9, `${paper}: ${JSON.stringify(b)} on the paper`);
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i], boxes[j]), `${paper}: ${pg.placements[i].item.code} and ${pg.placements[j].item.code} apart`);
      const kinds = new Set(pg.placements.map((pl) => pl.item.kind === 'sticker'));
      assert.equal(kinds.size, 1, 'stickers never share a page with plain prints');
      assert.equal(!!pg.stickers, kinds.has(true));
    }
    assert.ok(pages[0].placements.some((pl) => pl.item.kind === 'print'), 'the book spines lead');
  }
  const cut = printSheetLayout(k, ck, { mode: 'cricut' });
  for (const pg of cut.pages) for (const pl of pg.placements) assert.ok(pl.x >= 0 && pl.y >= 0 && pl.x + pl.w <= PRINT_AREA.w + 1e-9 && pl.y + pl.h <= PRINT_AREA.h + 1e-9);
});

test('each page shows its letter, every code in a bubble, a 50 mm check line; Print Then Cut pages have no labels', () => {
  const { pages } = printSheetLayout(kit, c);
  const svg = printPageSVG(pages[0], {}, { title: kit.name, scale: kit.scale });
  assert.match(svg, new RegExp(`>${c.printLetter}</text>`));
  for (const pl of pages[0].placements) assert.ok(svg.includes(`data-code="${pl.item.code}"`), pl.item.code);
  assert.match(svg, /50 mm/);
  const cricut = printPageSVG(printSheetLayout(kit, c, { mode: 'cricut' }).pages[0], {}, { scale: kit.scale });
  assert.ok(!cricut.includes('print-code') && !cricut.includes('50 mm'));
  const pdf = Buffer.from(printSheetPDF(pages, {}, { title: kit.name, scale: kit.scale })).toString('latin1');
  const has = (s) => pdf.includes(pdfString(s).slice(1, -1));
  assert.ok(has(`print sheet ${c.printLetter}`));
  for (const pr of c.prints) assert.ok(has(pr.code), pr.code);
  assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, pages.length);
});

test('the kit zip has the print sheet PDF, Print Then Cut pages and a README listing every code', () => {
  const k = withStickers();
  const ck = compileKit(k);
  const files = kitPrintSheetFiles(k, ck);
  const names = files.map((f) => f.name);
  assert.ok(names.includes('prints/print-sheet-a4.pdf'));
  assert.ok(names.some((n) => /^prints\/print-then-cut-1\.svg$/.test(n)));
  const readme = files.find((f) => f.name === 'prints/README.txt').data;
  for (const it of printItems(k, ck)) assert.ok(readme.includes(it.code), it.code);
  assert.match(readme, /sticker paper/);
  assert.match(zipFileList(files), /print sheet/);
  const k3 = defaultKit();
  k3.items = [];
  k3.look = {};
  const c3 = compileKit(k3);
  if (!printItems(k3, c3).length) assert.deepEqual(kitPrintSheetFiles(k3, c3), []);
});

test('a piece page lists its prints by code, with small pictures of them', () => {
  const pages = piecePages(kit, c);
  const shelf = pages.find((p) => p.title === 'Bookshelf');
  const lines = printLines(shelf, c);
  assert.deepEqual(lines[0], { code: `${c.printLetter}1-${c.printLetter}4`, text: 'book spines' });
  const html = guideHTML(kit, c);
  const page = html.slice(html.indexOf('data-piece="Bookshelf"'), html.indexOf('data-piece="Armchair"'));
  assert.ok(page.includes(`${c.printLetter}1-${c.printLetter}4`));
  assert.equal((page.match(/class="print-item"/g) || []).length, 4);
  const ids = [...html.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'clip ids are unique in the guide');
  const pdf = Buffer.from(guidePDF(kit, c, {})).toString('latin1');
  assert.ok(pdf.includes(pdfString(`PRINTS · SHEET ${c.printLetter}`).slice(1, -1)));
  assert.match(printItemSVG(printItems(kit, c).find((it) => it.kind === 'print'), {}, { scale: kit.scale }), /^<svg[^>]+class="print-item"/);
});

test('what the paper has no room for is never promised: a huge TV screen at 1:6 is left out of the steps and the piece page', () => {
  const k = defaultKit();
  k.scale = 6;
  k.stickerPaper = 'letter';
  const card = k.items.find((x) => x.type === 'nightstand' || /card/.test(x.material || ''))?.material;
  k.items = [...k.items, { type: 'tv', params: { w: 150, h: 120 }, wall: 'left', pos: 0, elev: 120, material: card }];
  const ck = compileKit(k);
  const tv = ck.parts.find((p) => p.paint === 'screen');
  assert.ok(tv, 'the TV is painted as a screen');
  const it = printItems(k, ck).find((x) => x.code === tv.code);
  assert.equal(it.fits, false);
  assert.ok(printSheetLayout(k, ck, { paper: 'letter' }).oversize.some((x) => x.code === tv.code));
  const text = buildSteps(k, ck).flatMap((s) => s.text).join(' ');
  assert.ok(!new RegExp(`${tv.code}[^.]*on print sheet`).test(text), 'no step sends you to look for it');
  const pg = piecePages(k, ck).find((p) => p.title === tv.group);
  if (pg) assert.ok(!printLines(pg, ck).some((l) => l.code === tv.code));
});

test('the print sheet note comes before the part is glued in, and a piece\'s own note stays on its own steps', () => {
  const steps = buildSteps(kit, c);
  const handle = c.parts.find((p) => /^Handle/.test(p.name));
  const st = steps.find((s) => s.parts.includes(handle.id));
  assert.match(st.text[0], new RegExp(`^${handle.code}.*on print sheet`), 'the first line of the step that glues the handles on');
  const add = steps.find((s) => s.title === 'Add the book spines');
  assert.equal(add.text.length, 1, 'the optional spines step carries nothing else');
});
