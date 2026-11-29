// A second packer beside the shelf rows: MaxRects (free rectangles, parts may
// turn 90°), tried with a few sort orders and scores. compileKit keeps it only
// when it needs fewer sheets, so a layout never gets worse or changes for nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { packMaxRects, packBest, packShelves, SHEET_MARGIN, PART_GAP } from '../src/nest.js';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { effectiveSheet } from '../src/materials.js';

/** Every placement on the sheet, inside the margin, the part's own size, and at least `gap` from every other. */
function assertValid(sheet, margin = SHEET_MARGIN, gap = PART_GAP) {
  const eps = 1e-9;
  for (const p of sheet.placements) {
    assert.ok(p.x >= margin - eps && p.y >= margin - eps, 'inside the top-left margin');
    assert.ok(p.x + p.w <= sheet.w - margin + eps && p.y + p.h <= sheet.h - margin + eps, 'inside the bottom-right margin');
    assert.equal(p.rot ? p.part.h : p.part.w, p.w, 'rot says which way it lies');
    assert.equal(p.rot ? p.part.w : p.part.h, p.h);
    assert.equal(p.angle ?? (p.rot ? 90 : 0), p.rot ? 90 : 0, 'angle agrees with rot');
  }
  sheet.placements.forEach((a, i) => sheet.placements.slice(i + 1).forEach((b) => {
    const apart = a.x + a.w + gap <= b.x + eps || b.x + b.w + gap <= a.x + eps || a.y + a.h + gap <= b.y + eps || b.y + b.h + gap <= a.y + eps;
    assert.ok(apart, `#${a.part.id} and #${b.part.id} keep the gap`);
  }));
}
const ids = (r) => r.sheets.flatMap((s) => s.placements.map((p) => p.part.id)).concat(r.oversize.map((p) => p.id)).sort((a, b) => a - b);

/** Deterministic pseudo-random parts. */
function randomParts(seed, n, max = 200) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, w: 5 + Math.round(rnd() * max), h: 5 + Math.round(rnd() * max * 0.7) }));
}

const bigAndSmall = () => [{ id: 1, w: 200, h: 200 }, ...Array.from({ length: 7 }, (_, i) => ({ id: i + 2, w: 60, h: 60 }))];

test('packMaxRects: fills the space beside a big part that shelf rows leave empty', () => {
  const parts = bigAndSmall();
  assert.equal(packShelves(parts, 279, 279).sheets.length, 2, 'shelf rows need two sheets');
  const r = packMaxRects(parts, 279, 279);
  assert.equal(r.sheets.length, 1);
  assertValid(r.sheets[0]);
  assert.deepEqual(ids(r), parts.map((p) => p.id));
});

test('packMaxRects: every part placed once, inside the margin and the gap, on random sets', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const parts = randomParts(seed, 5 + (seed % 30));
    const r = packMaxRects(parts, 279, 279);
    assert.deepEqual(ids(r), parts.map((p) => p.id), `seed ${seed}`);
    for (const s of r.sheets) { assert.equal(s.w, 279); assert.equal(s.h, 279); assertValid(s); }
    assert.deepEqual(r.oversize, packShelves(parts, 279, 279).oversize, 'too big for the same parts as shelf rows');
  }
});

test('packMaxRects: the same parts always give the same layout', () => {
  const parts = randomParts(7, 25);
  assert.deepEqual(packMaxRects(parts, 216, 279), packMaxRects(structuredClone(parts), 216, 279));
});

test('packMaxRects: a part too big for the sheet either way is listed, not placed', () => {
  const r = packMaxRects([{ id: 1, w: 500, h: 10 }, { id: 2, w: 20, h: 20 }], 200, 150);
  assert.deepEqual(r.oversize.map((p) => p.id), [1]);
  assert.equal(r.sheets.length, 1);
});

test('packBest: never more sheets than shelf rows, and the shelf layout itself on a tie', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const parts = randomParts(seed, 5 + (seed % 30));
    const shelf = packShelves(parts, 279, 279), best = packBest(parts, 279, 279);
    assert.ok(best.sheets.length <= shelf.sheets.length, `seed ${seed}`);
    if (best.sheets.length === shelf.sheets.length) assert.deepEqual(best, shelf, `seed ${seed}: unchanged when nothing is saved`);
    for (const s of best.sheets) assertValid(s);
  }
  assert.equal(packBest(bigAndSmall(), 279, 279).sheets.length, 1);
});

test('compileKit: every room type keeps or saves sheets, with every part placed once', () => {
  for (const machine of ['maker', 'joyxtra']) for (const scale of [24, 12]) for (const { id } of ROOM_TYPES) {
    const c = compileKit({ ...applyRoomType(defaultKit(), id), machine, scale });
    for (const m of c.usedMats) {
      const [sw, sh] = effectiveSheet(m, c.machine);
      const mine = c.parts.filter((p) => p.material === m.id);
      const shelf = packShelves(mine, sw, sh);
      const now = c.sheets.filter((s) => s.material.id === m.id);
      assert.ok(now.length <= shelf.sheets.length, `${id} ${machine} 1:${scale} / ${m.id}`);
      for (const s of now) assertValid(s);
      const placed = now.flatMap((s) => s.placements.map((p) => p.part.id)).sort((a, b) => a - b);
      assert.deepEqual(placed, shelf.sheets.flatMap((s) => s.placements.map((p) => p.part.id)).sort((a, b) => a - b));
    }
  }
});

test('compileKit: gallery kits on a Joy Xtra and at 1:12 need fewer sheets than shelf rows alone', () => {
  const dir = new URL('../kits/', import.meta.url);
  for (const [machine, scale] of [['joyxtra', 24], ['maker', 12]]) {
    let shelf = 0, now = 0;
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.kit.json'))) {
      const c = compileKit({ ...JSON.parse(readFileSync(new URL(f, dir), 'utf8')).kit, machine, scale });
      now += c.sheets.length;
      for (const m of c.usedMats) {
        const [sw, sh] = effectiveSheet(m, c.machine);
        shelf += packShelves(c.parts.filter((p) => p.material === m.id), sw, sh).sheets.length;
      }
    }
    assert.ok(now < shelf, `${machine} 1:${scale}: ${now} sheets, ${shelf} with shelf rows`);
  }
});
