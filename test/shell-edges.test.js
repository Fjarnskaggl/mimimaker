// Shells at the edges of their sizes: shallow alleys, narrow bookshops and a
// low greenhouse knee wall build parts that fit together, or say clearly why
// they can't.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShell } from '../src/shells/index.js';
import { findOverlaps, outsideEnvelope } from '../src/shells/fit.js';

const shell = (type, gap, t, params = {}) => buildShell({ type, gap, clearance: 2, params }, { t });
const clean = (sh, t, what) => {
  assert.deepEqual(findOverlaps(sh.parts, t), [], `${what}: parts share space`);
  assert.deepEqual(outsideEnvelope(sh.parts, t, sh.dims), [], `${what}: parts outside the shell`);
};
const buildings = (sh, side = 'left') => sh.alley.buildings.filter((b) => b.side === side).length;

test('alley: a shallow gap gets as many buildings as fit, with a note, and nothing overlaps', () => {
  for (const [gap, params] of [
    [{ w: 120, h: 150, d: 40 }, { buildings: 6, backCavity: 15 }],
    [{ w: 120, h: 150, d: 50 }, { buildings: 6, backCavity: 15, layers: 3 }],
    [{ w: 100, h: 120, d: 30 }, { buildings: 4, backdrop: false, layers: 4 }],
  ]) {
    const sh = shell('alley', gap, 3, params);
    clean(sh, 3, JSON.stringify({ gap, params }));
    const n = buildings(sh);
    assert.ok(n >= 1 && n < params.buildings, `${n} of ${params.buildings} buildings`);
    assert.equal(buildings(sh, 'right'), n);
    assert.ok(sh.warnings.some((w) => /building/i.test(w.msg) && new RegExp(`\\b${n}\\b`).test(w.msg)), 'says how many fit');
  }
});

test('alley: every relief panel is a real panel, not turned inside out', () => {
  const sh = shell('alley', { w: 120, h: 150, d: 50 }, 3, { buildings: 6, backCavity: 15, layers: 3 });
  for (const p of sh.parts.filter((q) => q.layer > 0)) {
    const xs = p.polys[0].map(([x]) => x);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 1, `${p.name} has width`);
  }
});

test('alley: a gap too shallow for even one building says so, like a too-narrow street', () => {
  assert.throws(() => shell('alley', { w: 60, h: 60, d: 22 }, 3, { backCavity: 15 }), /deep|shallow/i);
});

test('alley: gaps that already fit are unchanged (same buildings, no new note)', () => {
  const sh = shell('alley', { w: 100, h: 230, d: 180 }, 2, {});
  assert.equal(buildings(sh), 3);
  assert.ok(!sh.warnings.some((w) => /buildings? fit/i.test(w.msg)));
});

test('bookshop: in a narrow gap the counter fits beside the side shelves, or is left out with a note', () => {
  for (const [gap, t, params] of [
    [{ w: 25, h: 150, d: 80 }, 3, {}], [{ w: 40, h: 150, d: 80 }, 3, {}], [{ w: 60, h: 150, d: 80 }, 2, { sideDepth: 25 }],
  ]) {
    const sh = shell('bookshop', gap, t, params);
    clean(sh, t, JSON.stringify(gap));
    if (!sh.parts.some((p) => p.role === 'counter')) assert.ok(sh.warnings.some((w) => /counter/i.test(w.msg)), 'says the counter was left out');
  }
  assert.ok(shell('bookshop', { w: 100, h: 230, d: 180 }, 2).parts.some((p) => p.role === 'counter'), 'a normal gap keeps its counter');
});

test('greenhouse: with a very low knee wall the roof light\'s wire hole stays clear of the floor joint', () => {
  for (const d of [40, 60, 80]) {
    const sh = shell('greenhouse', { w: d, h: d, d }, 3, { kneeHeight: 0.1 });
    clean(sh, 3, `${d} mm`);
  }
});
