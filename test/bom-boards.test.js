// A machine with a small mat (the Cricut Joy) cuts a board into mat-sized
// pieces: the bill counts the boards you buy, not the pieces, and says how many
// pieces come from each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { billOfMaterials, bomText } from '../src/build/bom.js';
import { kitMaterialCost } from '../src/export/cost.js';
import { kitCost } from '../src/ui/t3.js';

// the reading nook at 1:24 in its old 300 × 220 × 260 cm room: its chipboard fits a Joy mat in two pieces
const joy = () => { const k = { ...defaultKit(), scale: 24, machine: 'joy', currency: '$' }; k.room = { ...k.room, width: 300, depth: 220, height: 260 }; return k; };

test('Cricut Joy, default kit: both 108 × 279 chipboard pieces come from one 279 × 279 board', () => {
  const kit = joy();
  const compiled = compileKit(kit);
  assert.equal(compiled.sheets.filter((s) => s.material.id === 'chip2').length, 2, 'two mat-sized pieces of chipboard');
  const bom = billOfMaterials(kit, compiled);
  const chip = bom.sheets.find((s) => s.id === 'chip2');
  assert.equal(chip.qty, 1, 'one board bought');
  assert.equal(chip.cost.low, 1.5);
  assert.match(chip.note, /279 × 279 mm/);
  assert.match(chip.note, /2 mat-sized pieces \(108 × 279 mm\)/);
  const text = bomText(bom);
  assert.match(text, /^\s+1 × Chipboard 2\.0 mm sheet — 279 × 279 mm/m);
  assert.doesNotMatch(text, /2 × Chipboard 2\.0 mm sheet/);
});

test('one mat-sized piece from a board says nothing extra', () => {
  const bom = billOfMaterials(joy(), compileKit(joy()));
  const felt = bom.sheets.find((s) => s.id === 'felt');
  assert.equal(felt.qty, 1);
  assert.doesNotMatch(felt.note, /mat-sized/);
});

test('kitMaterialCost counts boards from how many mat-sized pieces fit on one', () => {
  const compiled = compileKit(joy());
  const cost = kitMaterialCost(compiled.sheets, { currency: '$' });
  const chip = cost.lines.find((l) => l.id === 'chip2');
  assert.equal(chip.sheets, 2, 'mat-sized pieces');
  assert.equal(chip.perBoard, 2, 'two 108 mm strips fit across a 279 mm board');
  assert.equal(chip.boards, 1);
  assert.equal(chip.cost, chip.boards * chip.pricePerSheet);
  // three pieces at two to a board take two boards
  const one = compiled.sheets.find((s) => s.material.id === 'chip2');
  assert.equal(kitMaterialCost([one, one, one]).lines[0].boards, 2);
});

test('the Make step cost and the bill of materials agree', () => {
  const kit = joy();
  const compiled = compileKit(kit);
  const make = kitCost(kit, compiled);
  const bom = billOfMaterials(kit, compiled);
  for (const l of make.lines) {
    const line = bom.sheets.find((s) => s.id === l.id);
    assert.equal(line.qty, l.boards, l.id);
    assert.equal(line.cost.low, l.cost, l.id);
  }
});

test('on a machine whose mat takes the whole board, boards = sheets as before', () => {
  const kit = defaultKit();
  const compiled = compileKit(kit);
  for (const l of kitMaterialCost(compiled.sheets).lines) {
    assert.equal(l.boards, l.sheets, l.id);
    assert.equal(l.cost, Math.round(l.sheets * l.pricePerSheet * 100) / 100);
  }
});
