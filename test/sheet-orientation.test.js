// Two layout wins: a material sheet bigger than the machine's mat can go on
// it either way round, and shelf rows can run along either side of the sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { effectiveSheet, MACHINES, DEFAULT_MATERIALS } from '../src/materials.js';
import { packParts, packShelves, SHEET_MARGIN, PART_GAP } from '../src/nest.js';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';

const area = ([w, h]) => w * h;

test('effectiveSheet: a landscape sheet bigger than the mat goes on it turned, if that keeps more of it', () => {
  const big = { sheet: [600, 300] };
  assert.deepEqual(effectiveSheet(big, MACHINES.maker), [292, 597]);
  assert.deepEqual(effectiveSheet({ sheet: [300, 600] }, MACHINES.maker), [292, 597], 'portrait was already right');
  assert.deepEqual(effectiveSheet({ sheet: [300, 200] }, MACHINES.joy), [108, 292]);
  assert.deepEqual(effectiveSheet({ sheet: [100, 100] }, MACHINES.joy), [100, 100], 'a sheet that fits stays as it is');
});

test('effectiveSheet: every preset material on every machine is as before (ties keep the sheet as entered)', () => {
  for (const m of DEFAULT_MATERIALS) for (const machine of Object.values(MACHINES)) {
    const [w, h] = m.sheet, [cw, ch] = machine.cut;
    assert.deepEqual(effectiveSheet(m, machine), [Math.min(w, cw), Math.min(h, ch)], `${m.id} on ${machine.name}`);
  }
});

test('effectiveSheet: the result always fits the mat as it lies, and never loses area against the old clip', () => {
  for (const machine of Object.values(MACHINES)) for (const sheet of [[600, 300], [300, 600], [279, 216], [216, 279], [500, 120], [90, 400]]) {
    const [w, h] = effectiveSheet({ sheet }, machine);
    assert.ok(w <= machine.cut[0] && h <= machine.cut[1], `${sheet} on ${machine.name}`);
    assert.ok(area([w, h]) >= area([Math.min(sheet[0], machine.cut[0]), Math.min(sheet[1], machine.cut[1])]));
  }
});

test('compileKit: a 597×292 custom sheet on the Maker is used turned, and needs fewer sheets', () => {
  const kit = defaultKit();
  const flat = (sheet) => ({ ...kit, materials: kit.materials.map((m) => ({ ...m, sheet })) });
  const turned = compileKit(flat([597, 292]));
  const upright = compileKit(flat([292, 597]));
  assert.ok(turned.sheets.every((s) => s.w === 292 && s.h === 597), 'sheets are laid out portrait, as on the mat');
  assert.equal(turned.sheets.length, upright.sheets.length, 'the same as entering it portrait');
});

/** Every placement on the sheet, inside the margin, and at least `gap` from every other. */
function assertValid(sheet, margin = SHEET_MARGIN, gap = PART_GAP) {
  const eps = 1e-9;
  for (const p of sheet.placements) {
    assert.ok(p.x >= margin - eps && p.y >= margin - eps, 'inside the top-left margin');
    assert.ok(p.x + p.w <= sheet.w - margin + eps && p.y + p.h <= sheet.h - margin + eps, 'inside the bottom-right margin');
    assert.deepEqual([p.w, p.h].sort(), [p.part.w, p.part.h].sort(), 'its box is the part, maybe turned');
    assert.equal(p.rot ? p.part.h : p.part.w, p.w, 'rot says which way it lies');
  }
  sheet.placements.forEach((a, i) => sheet.placements.slice(i + 1).forEach((b) => {
    const apart = a.x + a.w + gap <= b.x + eps || b.x + b.w + gap <= a.x + eps || a.y + a.h + gap <= b.y + eps || b.y + b.h + gap <= a.y + eps;
    assert.ok(apart, `#${a.part.id} and #${b.part.id} keep the gap`);
  }));
}

test('packShelves: rows down the sheet when that needs fewer sheets', () => {
  const parts = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, w: 120, h: 60 }));
  assert.equal(packParts(parts, 216, 279).sheets.length, 2, 'rows across need two sheets');
  const best = packShelves(parts, 216, 279);
  assert.equal(best.sheets.length, 1);
  assert.equal(best.oversize.length, 0);
  for (const s of best.sheets) { assert.equal(s.w, 216); assert.equal(s.h, 279); assertValid(s); }
  assert.deepEqual(best.sheets.flatMap((s) => s.placements.map((p) => p.part.id)).sort(), [1, 2, 3, 4, 5, 6]);
});

test('packShelves: the usual layout when turning the rows saves nothing', () => {
  const parts = [{ id: 1, w: 100, h: 40 }, { id: 2, w: 60, h: 60 }, { id: 3, w: 30, h: 90 }, { id: 4, w: 500, h: 10 }];
  assert.deepEqual(packShelves(parts, 279, 279), packParts(parts, 279, 279));
});

test('compileKit: on a Joy Xtra, gallery kits never use more sheets than rows across, and some use fewer', () => {
  const dir = new URL('../kits/', import.meta.url);
  let before = 0, after = 0;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.kit.json'))) {
    const kit = { ...JSON.parse(readFileSync(new URL(f, dir), 'utf8')).kit, machine: 'joyxtra' };
    const c = compileKit(kit);
    for (const m of c.usedMats) {
      const [sw, sh] = effectiveSheet(m, c.machine);
      const across = packParts(c.parts.filter((p) => p.material === m.id), sw, sh).sheets.length;
      const now = c.sheets.filter((s) => s.material.id === m.id);
      assert.ok(now.length <= across, `${f} / ${m.id}: ${now.length} > ${across}`);
      for (const s of now) assertValid(s);
      before += across; after += now.length;
    }
  }
  assert.ok(after < before, `${after} sheets, ${before} with rows across only`);
});
