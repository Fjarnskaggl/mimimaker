// Part codes (kit printouts, PR 1): every cut sheet gets a letter (A, B, …)
// and the parts on it are numbered in reading order, so "K5" is the fifth
// part on sheet K. The code is what a person sees everywhere: the sheet
// preview, the pen-drawn label, the guide, the PDF guide and the warnings.
// Part ids stay the same inside the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { sheetLetter, codeText, partCode, assignCodes, codeParts, labelText } from '../src/codes.js';
import { partLabel } from '../src/labels.js';
import { strokeText } from '../src/labels.js';
import { sheetCutSVG, sheetPreviewSVG } from '../src/svg.js';
import { guideHTML } from '../src/guide.js';
import { buildSteps } from '../src/build/steps.js';
import { zipCutFiles, partsList } from '../src/export/bundle.js';

const kit = defaultKit();
const c = compileKit(kit);
const CODE = /^[A-Z]+[1-9]\d*$/;

test('sheet letters run A to Y, then AA, AB, skipping I, O, S and Z (a pen draws them like 1, 0, 5, 2)', () => {
  assert.deepEqual([0, 1, 7, 8, 21, 22, 23, 43, 44].map(sheetLetter), ['A', 'B', 'H', 'J', 'Y', 'AA', 'AB', 'AY', 'BA']);
  const all = Array.from({ length: 600 }, (_, i) => sheetLetter(i));
  assert.equal(new Set(all).size, all.length, 'every letter is new');
  assert.ok(all.every((l) => !/[IOSZ]/.test(l)));
});

test('reading order survives a tall part: the parts beside it are numbered row by row', () => {
  const part = (id) => ({ id });
  const pl = (id, x, y, w, h) => ({ part: part(id), x, y, w, h });
  // a full-height wall on the left, then two rows of small parts to its right
  const sheet = { placements: [pl(1, 0, 0, 40, 270), pl(2, 50, 0, 30, 20), pl(3, 90, 0, 30, 20), pl(4, 50, 30, 30, 20), pl(5, 90, 30, 30, 20)] };
  assignCodes([sheet]);
  assert.deepEqual(sheet.placements.map((p) => p.part.code), ['A1', 'A2', 'A3', 'A4', 'A5']);
});

test('true-shape nesting that saves a sheet recodes the parts for the new sheets', () => {
  const c2 = compileKit(kit);
  const mat = c2.sheets.find((s) => s.count > 1).material;
  const mine = c2.sheets.filter((s) => s.material.id === mat.id);
  // pretend the nester fitted the material on one sheet fewer: move the last sheet's parts onto the first
  const last = mine[mine.length - 1];
  const first = mine[0];
  first.placements.push(...last.placements.map((p) => ({ ...p, y: first.h + 1 })));
  c2.sheets = c2.sheets.filter((s) => s !== last);
  codeParts(c2);
  const letters = c2.sheets.map((s) => s.letter);
  assert.deepEqual(letters, c2.sheets.map((_, i) => sheetLetter(i)));
  for (const s of c2.sheets) for (const pl of s.placements) assert.ok(pl.part.code.startsWith(s.letter), `${pl.part.code} on ${s.letter}`);
  const steps = buildSteps(kit, c2).flatMap((st) => st.text).join(' ');
  const moved = last.placements[0].part;
  assert.ok(steps.includes(moved.code) || !steps.includes(`#${moved.id}`), 'step text follows the new codes');
  assert.ok(!c2.warnings.some((w) => /(^|[^&\w])#\d+\b/.test(w.msg) && !/larger than/.test(w.msg)));
});

test('a part too thin for its code still gets its number drawn: the sheet gives the letter', () => {
  const thin = { id: 7, polys: [[[0, 0], [30, 0], [30, 2.2], [0, 2.2]]], w: 30, h: 2.2, scores: [] };
  thin.label = partLabel(thin);
  const c3 = { parts: [thin], sheets: [{ placements: Array.from({ length: 12 }, (_, i) => ({ part: i === 11 ? thin : { id: 100 + i, polys: [[[0, 0], [9, 0], [9, 9], [0, 9]]], w: 9, h: 9, scores: [], label: { x: 4.5, y: 4.5, size: 3, d: 4.5 } }, x: i * 10, y: 0, w: 9, h: 9 })) }], warnings: [], groups: [] };
  codeParts(c3);
  assert.equal(thin.code, 'A12');
  if (thin.label.fits !== false) assert.ok(labelText(thin) === 'A12' || labelText(thin) === '12', labelText(thin));
});

test('parts.txt lists the parts sheet by sheet, then by number', () => {
  const sheets = [{ placements: [{ part: { code: 'A10', group: 'g', name: 'x' } }, { part: { code: 'A2', group: 'g', name: 'y' } }] }, { placements: [{ part: { code: 'AA1', group: 'g', name: 'z' } }] }];
  const rows = partsList({ sheets }, { name: 'Test' }).split('\n').filter((l) => /^[A-Z]+\d/.test(l)).map((l) => l.split(' ')[0]);
  assert.deepEqual(rows, ['A2', 'A10', 'AA1']);
});

test('every sheet has its own letter and every part on it a code from that letter', () => {
  const letters = c.sheets.map((s) => s.letter);
  assert.equal(new Set(letters).size, letters.length, 'letters are unique');
  assert.deepEqual(letters, c.sheets.map((_, i) => sheetLetter(i)));
  const seen = new Set();
  for (const s of c.sheets) {
    const nums = s.placements.map((pl) => {
      assert.match(pl.part.code, CODE);
      assert.ok(pl.part.code.startsWith(s.letter), `${pl.part.code} is on sheet ${s.letter}`);
      assert.ok(!seen.has(pl.part.code), `${pl.part.code} is used once`);
      seen.add(pl.part.code);
      return Number(pl.part.code.slice(s.letter.length));
    }).sort((a, b) => a - b);
    assert.deepEqual(nums, nums.map((_, i) => i + 1), `sheet ${s.letter} numbers its parts 1..n`);
  }
  for (const p of c.parts) assert.equal(partCode(p), p.code || `#${p.id}`);
});

test('parts are numbered in reading order: top row first, left to right', () => {
  for (const s of c.sheets) {
    const byNum = [...s.placements].sort((a, b) => Number(a.part.code.slice(s.letter.length)) - Number(b.part.code.slice(s.letter.length)));
    for (let i = 1; i < byNum.length; i++) {
      const a = byNum[i - 1], b = byNum[i];
      assert.ok(a.y <= b.y + Math.max(a.h, b.h), `sheet ${s.letter}: ${a.part.code} comes before ${b.part.code}`);
    }
  }
});

test('codes do not depend on anything but the layout: the same kit gets the same codes', () => {
  const again = compileKit(kit);
  assert.deepEqual(again.parts.map((p) => p.code), c.parts.map((p) => p.code));
});

test('codeText swaps #id for the part code and leaves colours and other text alone', () => {
  const p = c.parts[3];
  assert.equal(codeText(`Glue #${p.id} in place.`, c), `Glue ${p.code} in place.`);
  assert.equal(codeText('fill="#000000" and #ff0 and &#39; and #99999', c), 'fill="#000000" and #ff0 and &#39; and #99999');
});

test('the pen draws letters too, one stroke font for the whole code', () => {
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') assert.ok(strokeText(ch, 0, 0, 4).length >= 1, `${ch} has strokes`);
  const segs = strokeText('K5', 10, 10, 4);
  for (const seg of segs) for (const [x, y] of seg) {
    assert.ok(x >= 10 - 4 && x <= 10 + 4 && y >= 8 - 1e-9 && y <= 12 + 1e-9, 'inside the label box');
  }
});

test('sheet previews and pen-drawn cut files show the code', () => {
  const s = c.sheets.find((x) => x.placements.length > 1);
  const pl = s.placements[0];
  const prev = sheetPreviewSVG(s);
  assert.ok(prev.includes(`>${pl.part.code}</text>`), 'the preview labels the part with its code');
  assert.ok(prev.includes(`<title>${pl.part.code} `), 'hovering names the code');
  assert.ok(prev.includes(`>${s.letter}</text>`), 'the sheet letter is on the preview');
  const withLetters = sheetCutSVG(s, { drawLabels: true });
  const without = sheetCutSVG({ ...s, placements: s.placements.map((p) => ({ ...p, part: { ...p.part, code: p.part.code.replace(/^[A-Z]+/, '') } })) }, { drawLabels: true });
  assert.ok(withLetters.length > without.length, 'the pen draws the letter as well as the number');
});

test('the guide and build steps talk in codes, not #ids', () => {
  const html = guideHTML(kit, c);
  const steps = buildSteps(kit, c);
  const shelf = c.parts.find((p) => p.group === 'Bookshelf');
  assert.ok(html.includes(shelf.code), 'the guide names the bookshelf part by code');
  for (const st of steps) for (const t of st.text) assert.doesNotMatch(t, /(^|[^&\w])#\d+\b/, `step "${st.title}" has no #id: ${t}`);
  assert.doesNotMatch(html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/#[0-9a-fA-F]{3,8}\b(?=[;"'),\s])/g, ''), /\bparts? #\d+/, 'no "part #12" left in the guide');
});

test('the all-machines zip lists each other machine\'s codes, since its sheets differ', () => {
  const { files, readme } = zipCutFiles(kit, c, compileKit, { allMachines: true });
  const lists = files.filter((f) => f.name.endsWith('/parts.txt'));
  assert.ok(lists.length >= 2, 'a parts list for the other machines');
  assert.ok(!files.some((f) => f.name === `cut-files/${kit.machine}/parts.txt`), 'the guide already covers the chosen machine');
  const joy = lists.find((f) => f.name.startsWith('cut-files/joy/'));
  assert.match(joy.data, /^A1 +\S/m);
  assert.match(readme, /parts\.txt/);
});
