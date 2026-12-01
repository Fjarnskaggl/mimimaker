// The guide's materials table counts boards bought, like the bill of
// materials and the Make step (#144): on a machine with a small mat (the
// Cricut Joy) a board is cut into mat-sized pieces, and the table says so
// rather than printing the piece count beside the full board size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { guideHTML } from '../src/guide.js';
import { guidePDF } from '../src/build/pdfguide.js';
import { billOfMaterials } from '../src/build/bom.js';
import { kitMaterialCost } from '../src/export/cost.js';
import { pdfString } from '../src/export/pdf.js';

const latin1 = (bytes) => Buffer.from(bytes).toString('latin1');
const pageText = (pdf) => [...pdf.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => m[1]).join('\n');
const has = (pdf, s) => pageText(pdf).includes(pdfString(s).slice(1, -1));

// the rows of the guide's materials table: [name, thickness, sheets, blade?]
const materialRows = (html) => {
  const at = html.indexOf('<th>Material</th><th>Thick</th><th>Sheets</th>');
  assert.ok(at >= 0, 'materials table');
  const table = html.slice(at, html.indexOf('</table>', at));
  return [...table.matchAll(/<tr><td>([\s\S]*?)<\/tr>/g)]
    .map((m) => m[1].split(/<\/td><td>/).map((c) => c.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')));
};
// the reading nook at 1:24 in its old 300 × 220 × 260 cm room: its chipboard fits a Joy mat in two pieces
const joy = () => { const k = { ...defaultKit(), scale: 24, machine: 'joy', currency: '$' }; k.room = { ...k.room, width: 300, depth: 220, height: 260 }; return k; };

test('Cricut Joy, default kit: the guide table shows one 279 × 279 board cut into two mat-sized pieces', () => {
  const kit = joy();
  const compiled = compileKit(kit);
  const chip = kitMaterialCost(compiled.sheets).lines.find((l) => l.id === 'chip2');
  assert.equal(chip.sheets, 2);
  assert.equal(chip.boards, 1);
  const rows = materialRows(guideHTML(kit, compiled));
  const row = rows.find((r) => r[0] === 'Chipboard 2.0 mm');
  assert.equal(row[2], '1 × 279×279 mm · cut into 2 mat-sized pieces (108 × 279 mm)');
  // the bill of materials in the same guide says the same
  const bill = billOfMaterials(kit, compiled).sheets.find((s) => s.id === 'chip2');
  assert.equal(bill.qty, 1);
  assert.match(bill.note, /cut into 2 mat-sized pieces \(108 × 279 mm\)/);
  // every row's board count is the bill's
  for (const l of kitMaterialCost(compiled.sheets).lines) {
    const r = rows.find((x) => x[0] === l.name);
    assert.match(r[2], new RegExp(`^${l.boards} × `), l.id);
    if (l.sheets === l.boards) assert.doesNotMatch(r[2], /mat-sized/, l.id);
  }
});

test('Cricut Joy, default kit: the guide PDF table agrees', () => {
  const kit = joy();
  const pdf = latin1(guidePDF(kit, compileKit(kit)));
  assert.ok(has(pdf, '1 × 279×279 mm'), 'one board');
  assert.ok(has(pdf, '(108 × 279 mm)'), 'mat-sized piece size');
  assert.ok(!has(pdf, '2 × 279×279 mm'), 'no piece count beside the board size');
  const cover = pageText(pdf).split('Bill of materials')[0];
  assert.match(cover, /mat-sized/, 'the cover table names the mat-sized pieces');
});

// main's table: the sheet count beside the material's board size
const mainCell = (compiled, m) => `${compiled.sheets.filter((s) => s.material.id === m.id).length} × ${m.sheet[0]}×${m.sheet[1]} mm`;

test('the default machine reads as before, default kit and every room type', () => {
  const kits = [defaultKit(), ...ROOM_TYPES.map((r) => applyRoomType(defaultKit(), r.id))];
  for (const kit of kits) {
    const compiled = compileKit(kit);
    const rows = materialRows(guideHTML(kit, compiled));
    assert.equal(rows.length, compiled.usedMats.length, kit.name);
    compiled.usedMats.forEach((m, i) => assert.equal(rows[i][2], mainCell(compiled, m), `${kit.name}: ${m.name}`));
    const pdf = latin1(guidePDF(kit, compiled));
    for (const m of compiled.usedMats) assert.ok(has(pdf, mainCell(compiled, m)), `${kit.name} PDF: ${m.name}`);
    assert.doesNotMatch(pageText(pdf).split('Bill of materials')[0], /mat-sized/, kit.name);
  }
});
