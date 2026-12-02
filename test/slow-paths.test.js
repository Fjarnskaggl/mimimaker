// Two paths that could freeze the tab (#1, third audit):
// - the thin-strip check (#149) measured every part edge against every other
//   edge, so a wall with thousands of holes, or a big alley facade, took
//   seconds to minutes to compile;
// - print-then-cut drew a part's whole texture once per print panel, and a
//   part stretched huge by a far-off opening never finished exporting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { normalizeKit } from '../src/app/kitio.js';
import { narrowestStrip, pointInPolygon, rectPoly } from '../src/geometry.js';
import { SHELLS } from '../src/shells/index.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { TEXTURES, textureShapes } from '../src/textures/index.js';
import { printableParts, printSheets, kitPrintCutFiles } from '../src/export/printcut.js';

const timed = (fn) => { const t0 = performance.now(); const v = fn(); return [v, performance.now() - t0]; };
const edgeCount = (polys) => polys.reduce((n, l) => n + l.length, 0);

// narrowestStrip as #149 wrote it: the answer the fast version must match exactly
function referenceStrip(polys) {
  const edges = polys.flatMap((poly) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]));
  const inside = (q) => { let c = false; for (const poly of polys) if (pointInPolygon(q, poly)) c = !c; return c; };
  let best = Infinity;
  for (const [a, b] of edges) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.5) continue;
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
    if (!inside([m[0] + nx * 0.01, m[1] + ny * 0.01])) { nx = -nx; ny = -ny; }
    if (!inside([m[0] + nx * 0.01, m[1] + ny * 0.01])) continue;
    let hit = Infinity;
    for (const [c, d] of edges) {
      if (c === a && d === b) continue;
      const ex = d[0] - c[0], ey = d[1] - c[1];
      const den = nx * ey - ny * ex;
      if (Math.abs(den) < 1e-12) continue;
      const wx = c[0] - m[0], wy = c[1] - m[1];
      const tt = (wx * ey - wy * ex) / den, uu = (wx * ny - wy * nx) / den;
      if (tt > 1e-6 && uu >= -1e-9 && uu <= 1 + 1e-9) hit = Math.min(hit, tt);
    }
    if (hit < Infinity && hit < L * 4) best = Math.min(best, hit);
  }
  return best;
}

const manyWindows = (n) => {
  const k = defaultKit();
  k.room.width = 1000; k.room.depth = 1000; k.room.height = 1000;
  k.openings = Array.from({ length: n }, (_, i) => ({ wall: ['back', 'left', 'right'][i % 3], kind: 'window', pos: 10 + (i * 7) % 980, sill: 10 + (i * 13) % 900, width: 5, height: 5 }));
  return k;
};
// built in code, not opened, so it skips normalizeKit (which now keeps at most
// MAX_OPENINGS): the strip check must stay fast however many holes a wall has
const alley = (g) => normalizeKit({ ...defaultKit(), shell: { type: 'alley', gap: { w: g, h: g, d: g * 0.75 }, params: {} } });

// ------------------------------------------------------------ thin strips
test('a kit with 5000 small windows compiles in seconds, not minutes', () => {
  const kit = JSON.parse(JSON.stringify(manyWindows(5000)));
  const [, ms] = timed(() => compileKit(kit));
  assert.ok(ms < 6000, `${ms.toFixed(0)} ms`); // 14–39 s before
});

test('an alley shell with a 3000 mm gap compiles in seconds', () => {
  const k = defaultKit();
  k.shell = { type: 'alley', gap: { w: 3000, h: 230, d: 180 }, clearance: 2, params: {} };
  const kit = normalizeKit(k);
  const [, ms] = timed(() => compileKit(kit));
  assert.ok(ms < 3000, `${ms.toFixed(0)} ms`); // 4.3 s before, 125 ms before #149
});

test('narrowestStrip does near-linear work on a 600 mm alley facade', () => {
  // counts the work instead of timing it, so a slow CI runner can't hide a
  // 10× slowdown: each edge looks at a handful of nearby edges, not all of them
  const c = compileKit(alley(600));
  const parts = c.parts.filter((p) => edgeCount(p.polys) > 1000);
  assert.ok(parts.length >= 2, 'the facades are big');
  for (const p of parts) {
    const n = edgeCount(p.polys);
    const stats = {};
    const w = narrowestStrip(p.polys, stats);
    assert.equal(stats.edges, n, `${p.name}: the work is counted`);
    const work = stats.pairs + stats.insideSteps;
    assert.ok(work < 300 * n, `${p.name}: ${n} edges, ${work} steps (${(work / n).toFixed(0)} per edge)`);
    assert.equal(w, referenceStrip(p.polys), p.name);
  }
});

test('narrowestStrip does near-linear work on a wall with 1700 windows', () => {
  const c = compileKit(manyWindows(5000));
  const wall = c.parts.reduce((a, p) => (edgeCount(p.polys) > edgeCount(a.polys) ? p : a));
  const n = edgeCount(wall.polys);
  assert.ok(n > 5000, `${n} edges`);
  const stats = {};
  narrowestStrip(wall.polys, stats);
  assert.equal(stats.edges, n);
  assert.ok(stats.pairs + stats.insideSteps < 300 * n, `${stats.pairs + stats.insideSteps} steps for ${n} edges`);
});

const sameAsReference = (polys, label) => {
  const got = narrowestStrip(polys), want = referenceStrip(polys);
  assert.ok(Object.is(got, want), `${label}: ${got} vs ${want}`);
};

test('narrowestStrip gives exactly the old answer on every room type, shell and gallery kit', () => {
  const kits = [];
  for (const rt of ROOM_TYPES) kits.push([rt.id, applyRoomType(defaultKit(), rt.id)]);
  for (const type of Object.keys(SHELLS)) {
    for (const gap of [{ w: 120, h: 160, d: 110 }, { w: 200, h: 250, d: 180 }, { w: 380, h: 420, d: 320 }]) {
      kits.push([`${type} ${gap.w}`, { ...defaultKit(), shell: { type, gap, params: {} } }]);
    }
  }
  const dir = new URL('../kits/', import.meta.url).pathname;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.kit.json'))) kits.push([f, JSON.parse(readFileSync(dir + f, 'utf8')).kit]);
  kits.push(['alley 300', alley(300)]);
  kits.push(['300 windows', manyWindows(300)]);
  let measured = 0;
  for (const [label, kit] of kits) {
    const seen = new Set();
    for (const p of compileKit(kit).parts) {
      const key = JSON.stringify(p.polys);
      if (seen.has(key)) continue;
      seen.add(key);
      sameAsReference(p.polys, `${label}: ${p.group} ${p.name}`);
      measured++;
    }
  }
  assert.ok(measured > 200, `${measured} part shapes`);
});

// small seeded PRNG so a failure is reproducible
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

test('narrowestStrip gives exactly the old answer on random polygons', () => {
  const r = rng(7);
  const star = (cx, cy, R, n, jag) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI, rr = R * (1 - jag * r());
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
  });
  for (let k = 0; k < 120; k++) {
    const n = 3 + Math.floor(r() * (k % 3 ? 40 : 400));
    const outer = star(0, 0, 50 + r() * 200, n, r() * 0.9);
    const polys = [outer];
    // holes well inside the smallest outer radius, some of them tiny and jagged
    const holes = Math.floor(r() * (k % 4 ? 3 : 60));
    for (let h = 0; h < holes; h++) {
      const R = 2 + r() * 6;
      polys.push(star((r() - 0.5) * 20, (r() - 0.5) * 20, R * 0.2, 3 + Math.floor(r() * 12), r() * 0.8));
    }
    sameAsReference(polys, `random ${k}`);
  }
  // rectilinear strips of every width, with grid-aligned slots (many parallel edges)
  for (let k = 0; k < 40; k++) {
    const W = 20 + r() * 400, H = 20 + r() * 200;
    const polys = [rectPoly(0, 0, W, H)];
    const cols = 1 + Math.floor(r() * 30), rows = 1 + Math.floor(r() * 10);
    const cw = W / cols, ch = H / rows, m = r() * Math.min(cw, ch) * 0.45;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) if (r() < 0.8) polys.push(rectPoly(i * cw + m, j * ch + m, cw - 2 * m, ch - 2 * m));
    sameAsReference(polys, `slots ${k}`);
  }
  // degenerate input is handled the same way
  for (const polys of [[], [[]], [[[0, 0]]], [[[0, 0], [10, 0]]], [rectPoly(0, 0, 10, 0)], [[[0, 0], [NaN, 0], [5, 5]]], [rectPoly(0, 0, 1e9, 3)]]) {
    sameAsReference(polys, JSON.stringify(polys));
  }
});

// ------------------------------------------------------- print then cut
const BIG = 1e6; // a backstop well above any real texture (a 1 m² chipboard swatch is ~45 000)

for (const size of [1e7, 1e307]) {
  test(`textureShapes over a ${size} mm box stops at a bounded number of shapes`, () => {
    for (const t of TEXTURES) {
      for (const [width, height] of [[size, 100], [100, size], [size, size]]) {
        const [tex, ms] = timed(() => textureShapes(t.id, { width, height, scale: 12, seed: 3 }));
        assert.ok(tex.shapes.length <= BIG, `${t.id} ${width}×${height}: ${tex.shapes.length} shapes`);
        assert.ok(ms < 5000, `${t.id} ${width}×${height}: ${ms.toFixed(0)} ms`);
      }
    }
  });

  test(`print-then-cut skips a ${size} mm wide textured part instead of tiling it forever`, () => {
    const kit = defaultKit();
    const compiled = compileKit(kit);
    const target = printableParts(compiled, kit)[0].part;
    const huge = { ...target, w: size, h: 50, polys: [rectPoly(0, 0, size, 50)] };
    const big = { ...compiled, parts: compiled.parts.map((p) => (p === target ? huge : p)) };
    const [files, ms] = timed(() => kitPrintCutFiles(big, kit));
    assert.ok(ms < 5000, `${ms.toFixed(0)} ms`);
    const readme = files.find((f) => f.name.endsWith('README.txt')).data;
    assert.match(readme, new RegExp(`\\b${target.code}\\b[^\\n]*missing here`), readme);
    // the rest still prints
    const { sheets } = printSheets(big, kit);
    const placed = new Set(sheets.flatMap((s) => s.placements.map((pl) => String(pl.part.id))));
    assert.equal(placed.has(String(target.id)), false);
    assert.ok(placed.size > 0);
  });
}

test('a big but real textured part still prints, in panels', () => {
  const kit = defaultKit();
  const compiled = compileKit(kit);
  const target = printableParts(compiled, kit)[0].part;
  const wide = { ...target, w: 1200, h: 600, polys: [rectPoly(0, 0, 1200, 600)] };
  const big = { ...compiled, parts: compiled.parts.map((p) => (p === target ? wide : p)) };
  const [res, ms] = timed(() => kitPrintCutFiles(big, kit));
  assert.ok(ms < 10000, `${ms.toFixed(0)} ms`);
  const { split, oversize } = printSheets(big, kit);
  assert.ok(split.includes(target.id));
  assert.deepEqual(oversize, []);
  assert.ok(res.length > 2);
});

const withPart = (w, h) => {
  const kit = defaultKit();
  const compiled = compileKit(kit);
  const target = printableParts(compiled, kit)[0].part;
  const part = { ...target, w, h, polys: [rectPoly(0, 0, w, h)] };
  return { kit, target, compiled: { ...compiled, parts: compiled.parts.map((p) => (p === target ? part : p)) } };
};

test('a 2000 mm square wall (the biggest book-nook gap) still prints, in a few seconds', () => {
  const { kit, target, compiled } = withPart(2000, 2000);
  const [files, ms] = timed(() => kitPrintCutFiles(compiled, kit));
  assert.ok(ms < 20000, `${ms.toFixed(0)} ms`);
  const { split, oversize } = printSheets(compiled, kit);
  assert.ok(split.includes(target.id), 'printed in panels');
  assert.deepEqual(oversize, []);
  assert.ok(files.length > 2);
});

test('an 8344 × 8352 mm wall stretched by a far-off opening is left out of print-then-cut quickly', () => {
  const { kit, target, compiled } = withPart(8344, 8352);
  const [files, ms] = timed(() => kitPrintCutFiles(compiled, kit));
  assert.ok(ms < 5000, `${ms.toFixed(0)} ms`); // 19.6 s before
  assert.ok(printSheets(compiled, kit).oversize.includes(target.id));
  assert.match(files.find((f) => f.name.endsWith('README.txt')).data, new RegExp(`\\b${target.code}\\b[^\\n]*missing here`));
});
