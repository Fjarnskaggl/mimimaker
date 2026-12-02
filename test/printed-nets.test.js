// Printed fold-up nets (kit printouts, PR 4): a card piece can be printed in
// a pattern (item.pattern). Its plain card parts move onto the print sheet in
// that pattern with their fold lines dashed, the 3D view shows it, and Build
// says to print it instead of cutting plain card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKit } from '../src/catalog.js';
import { compileKit, sanitizeKit, kitInputProblems } from '../src/kit.js';
import { buildSteps } from '../src/build/steps.js';
import { piecePages, printLines } from '../src/build/pages.js';
import { faceTexture } from '../src/textures/look.js';
import { PATTERN_TEXTURES } from '../src/textures/index.js';
import { printItems, printSheetLayout, printPageSVG, printSheetPDF } from '../src/export/printsheet.js';
import { splitPart, scoreSegments } from '../src/export/printcut.js';

const striped = () => {
  const k = defaultKit();
  k.items.find((it) => it.type === 'nightstand').pattern = 'wallpaper-stripes';
  return k;
};

test('a pattern is one of the wallpaper and floor patterns; anything else is dropped with a note', () => {
  assert.deepEqual(PATTERN_TEXTURES, ['wood-planks', 'tiles', 'brick', 'wallpaper-stripes', 'wallpaper-sprig']);
  const k = striped();
  k.items[0].pattern = 'tartan';
  const kit = sanitizeKit(k), problems = kitInputProblems(k);
  assert.equal(kit.items[0].pattern, undefined);
  assert.ok(problems.some((p) => /items\[0\]\.pattern/.test(p)), JSON.stringify(problems));
  assert.equal(kit.items.find((it) => it.type === 'nightstand').pattern, 'wallpaper-stripes');
});

test('a patterned card piece prints its plain card parts in it, in 3D too; painted handles and board pieces stay as they were', () => {
  const k = striped();
  const c = compileKit(k);
  const mine = c.parts.filter((p) => p.group === 'Nightstand');
  const net = mine.find((p) => /net/i.test(p.name));
  assert.deepEqual(net.printLook, { id: 'wallpaper-stripes', seed: k.items.findIndex((it) => it.type === 'nightstand') + 1 });
  for (const p of mine.filter((x) => x.paint)) assert.equal(p.printLook, undefined, `${p.name} keeps its paint`);
  const face = c.faces3d.find((f) => f.part === net.id);
  assert.equal(faceTexture(face, k).id, 'wallpaper-stripes', 'the 3D view wears the pattern');
  const k2 = defaultKit();
  k2.items.find((it) => it.type === 'armchair').pattern = 'brick';
  assert.ok(!compileKit(k2).parts.some((p) => p.printLook), 'chipboard is never printed');
  assert.ok(!compileKit(defaultKit()).parts.some((p) => p.printLook), 'no pattern, no print');
});

test('the net is on the print sheet under its own code, whole, its fold lines dashed', () => {
  const k = striped();
  const c = compileKit(k);
  const net = c.parts.find((p) => p.printLook);
  const it = printItems(k, c).find((x) => x.code === net.code);
  assert.equal(it.look.id, 'wallpaper-stripes');
  const { pages } = printSheetLayout(k, c);
  const page = pages.find((pg) => pg.placements.some((pl) => pl.item.code === net.code));
  assert.equal(page.placements.filter((pl) => pl.item.code.startsWith(net.code)).length, 1, 'not cut into panels');
  const svg = printPageSVG(page, {}, { scale: k.scale });
  const fold = svg.match(/<path class="fold" d="([^"]+)"/);
  assert.ok(fold, 'dashed fold lines');
  assert.equal((fold[1].match(/M/g) || []).length, net.folds.length, 'only the folds are dashed');
  // the drawer fronts are scored too, but only marked: thin solid lines, never folded
  const marks = scoreSegments(net.scores).length - net.folds.length;
  assert.ok(marks > 0, 'the nightstand net has drawer marks');
  const mark = svg.match(/<path class="mark" d="([^"]+)"/);
  assert.equal((mark?.[1].match(/M/g) || []).length, marks);
  const pdf = Buffer.from(printSheetPDF(pages, {}, { scale: k.scale })).toString('latin1');
  assert.match(pdf, /\[[\d.]+ [\d.]+\] 0 d/, 'dashed in the PDF too');
});

test('Build says to print the net instead of cutting plain card, in the step that folds it up; the piece page lists it', () => {
  const k = striped();
  const c = compileKit(k);
  const net = c.parts.find((p) => p.printLook);
  const st = buildSteps(k, c).find((s) => s.parts.includes(net.id));
  assert.match(st.text[0], new RegExp(`^${net.code} is on print sheet ${c.printLetter} in the piece's pattern: print it on card and cut it out there instead of from the plain card sheet, then fold it on the dashed lines\\.$`));
  const pg = piecePages(k, c).find((p) => p.title === 'Nightstand');
  assert.ok(printLines(pg, c).some((l) => l.code === net.code && /printed/.test(l.text)));
});

test('a net too big for the paper keeps its fold lines on every panel; a rect score is all four sides', () => {
  const part = {
    id: 7, name: 'Big net', w: 300, h: 100, polys: [[[0, 0], [300, 0], [300, 100], [0, 100]]],
    scores: [[[150, 0], [150, 100]], [[20, 20], [280, 20], [280, 80], [20, 80], [20, 20]]], folds: [[[150, 0], [150, 100]]],
  };
  assert.equal(scoreSegments(part.scores).length, 5);
  const panels = splitPart(part, 200, 200);
  assert.equal(panels.length, 2);
  for (const pn of panels) {
    assert.equal(pn.folds.length, 1, `${pn.id} keeps the fold`);
    assert.ok(pn.scores.length >= 3, `${pn.id} keeps its part of the rectangle`);
    for (const [a, b] of pn.scores) for (const [x, y] of [a, b]) assert.ok(x >= -1e-6 && x <= pn.w + 1e-6 && y >= -1e-6 && y <= pn.h + 1e-6);
  }
});

test('a board piece ignores a pattern left over from when it was card', () => {
  const k = striped();
  k.items.find((it) => it.type === 'nightstand').material = k.materials.find((x) => x.kind === 'board').id;
  assert.ok(!compileKit(k).parts.some((p) => p.printLook));
});
