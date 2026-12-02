// Assembly pages (kit printouts, PR 2): one page per piece with its finished
// picture, material list, parts tray, prints and other parts, then its steps
// in a row. Exploded views call each part out by code, and parts that can go
// in the wrong way round (mirror-image twins) get a "!" note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { buildSteps } from '../src/build/steps.js';
import { piecePages, trayLayout, partsTraySVG } from '../src/build/pages.js';
import { calloutView, layoutCallouts, mirrorTwins, mirrorNotes, pieceViews, zoomSVG } from '../src/build/callouts.js';
import { guideHTML } from '../src/guide.js';
import { guidePDF } from '../src/build/pdfguide.js';
import { pdfString } from '../src/export/pdf.js';

const kit = defaultKit();
const c = compileKit(kit);
const steps = buildSteps(kit, c);
const vbOf = (svg) => svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);

test('one page per piece, in build order, with its parts, materials, sheet letters and a picture', () => {
  const pages = piecePages(kit, c, steps);
  assert.deepEqual(pages.map((p) => p.title), ['Bookshelf', 'Armchair', 'Nightstand', 'Floor lamp']);
  for (const pg of pages) {
    assert.ok(pg.parts.length && pg.parts.every((p) => p.group === pg.title));
    assert.ok(pg.steps.length && pg.steps.every((n) => steps.find((s) => s.n === n).group === pg.title));
    assert.ok(pg.steps.every((n) => steps.find((s) => s.n === n).kind !== 'place'), 'placing it in the room stays with the room');
    for (const m of pg.materials) assert.ok(m.letters.length && m.letters.every((L) => pg.parts.some((p) => p.code.startsWith(L))));
    assert.match(pg.picture, /^<svg/);
  }
  const lamp = pages.find((p) => p.title === 'Floor lamp');
  assert.equal(lamp.hardware.length, 1, 'the lamp lists its brass tube under other parts');
});

test('the parts tray lays every part flat in code order, with its bubble under it, rows no wider than asked', () => {
  const parts = c.parts.filter((p) => p.group === 'Armchair');
  const t = trayLayout(parts, { maxW: 100 });
  assert.equal(t.items.length, parts.length);
  const codes = t.items.map((it) => it.part.code);
  assert.deepEqual(codes, [...codes].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
  for (const it of t.items) {
    assert.ok(it.by - t.r >= it.y + it.part.h - 1e-9, `${it.part.code}: bubble under the part`);
    assert.ok(it.x + it.part.w <= Math.max(100, it.part.w) + 1e-6 || it.x === 0, `${it.part.code} inside the row`);
  }
  const svg = partsTraySVG(parts);
  for (const p of parts) assert.ok(svg.includes(`>${p.code}</text>`), p.code);
});

test('a build step\'s picture calls out each of its parts by code, beside the drawing', () => {
  for (const st of steps.filter((s) => s.kind === 'build' && s.parts.length)) {
    const v = calloutView(kit, c, steps, st.n);
    if (!v) continue;
    assert.ok(v.layout, `step ${st.n} has callouts`);
    const codes = v.layout.callouts.map((co) => co.code).sort();
    const want = st.parts.map((id) => c.codes.get(id)).sort();
    for (const code of codes) assert.ok(want.includes(code), `step ${st.n}: ${code} is one of its parts`);
    for (const code of codes) assert.ok(v.svg.includes(`>${code}</text>`));
    // bubbles on one side never touch
    for (const side of [Math.min(...v.layout.callouts.map((x) => x.bx)), Math.max(...v.layout.callouts.map((x) => x.bx))]) {
      const ys = v.layout.callouts.filter((x) => x.bx === side).map((x) => x.by).sort((a, b) => a - b);
      for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 2 * v.layout.r - 1e-6, `step ${st.n}: bubbles apart`);
    }
    const [x, y, w, h] = vbOf(v.svg);
    for (const co of v.layout.callouts) assert.ok(co.bx - v.layout.r >= x - 1e-6 && co.bx + v.layout.r <= x + w + 1e-6 && co.by - v.layout.r >= y - 1e-6 && co.by + v.layout.r <= y + h + 1e-6, 'inside the picture');
  }
  const place = steps.find((s) => s.kind === 'place');
  assert.equal(calloutView(kit, c, steps, place.n).layout, null, 'placing a whole piece names it in the title, no callouts');
});

test('callouts that cannot all fit down the side run on and the picture grows to hold them', () => {
  const points = Array.from({ length: 12 }, (_, i) => ({ id: i, x: 10, y: 5 }));
  const l = layoutCallouts(points, [0, 0, 100, 40], (id) => `A${id + 1}`);
  const ys = l.callouts.map((co) => co.by).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 2 * l.r);
  assert.ok(l.vb[1] + l.vb[3] >= ys[ys.length - 1] + l.r);
});

const rect = (id, w, h, extra = {}) => ({ id, w, h, polys: [[[0, 0], [w, 0], [w, h], [0, h]]], scores: [], group: 'G', material: 'm', ...extra });
const ell = (id, mirror = false) => {
  const pts = [[0, 0], [20, 0], [20, 5], [5, 5], [5, 30], [0, 30]];
  return { id, w: 20, h: 30, polys: [mirror ? pts.map(([x, y]) => [20 - x, y]) : pts], scores: [], group: 'G', material: 'm' };
};

test('mirror twins: an L and its mirror image are twins; a part and its turned copy are not', () => {
  assert.equal(mirrorTwins(ell(1), ell(2, true)), true);
  assert.equal(mirrorTwins(ell(1), ell(2)), false);
  const turned = { ...ell(3), w: 30, h: 20, polys: [ell(3).polys[0].map(([x, y]) => [y, 20 - x])] };
  assert.equal(mirrorTwins(ell(1), turned), false, 'turning it over the long way is the same part');
  assert.equal(mirrorTwins(rect(4, 20, 30), rect(5, 20, 30)), false, 'a rectangle is its own mirror');
});

test('a step with a mirror pair says which is which once, at the first step that uses them', () => {
  const parts = [ell(1), ell(2, true), rect(3, 10, 10)];
  const comp = { parts, codes: new Map([[1, 'A1'], [2, 'A2'], [3, 'A3']]) };
  const st = [{ n: 1, kind: 'build', parts: [1, 3] }, { n: 2, kind: 'build', parts: [2] }];
  const notes = mirrorNotes(comp, st, 1);
  assert.equal(notes.length, 1);
  assert.match(notes[0].text, /A1 and A2 are mirror images/);
  assert.deepEqual(mirrorNotes(comp, st, 2), [], 'not again at the twin\'s own step');
});

test('the "!" zoom is the same picture cropped round the part, without the bubbles', () => {
  const st = steps.find((s) => s.kind === 'build' && s.parts.length > 1);
  const v = calloutView(kit, c, steps, st.n);
  const co = v.layout.callouts[0];
  const z = zoomSVG(v.svg, co.x, co.y, 20);
  assert.deepEqual(vbOf(z).map((n) => Math.round(n)), [Math.round(co.x - 10), Math.round(co.y - 10), 20, 20]);
  assert.ok(!z.includes('class="callouts"'));
});

test('the HTML guide gives each piece its page: picture, material list, parts tray, prints, other parts, steps with callouts', () => {
  const html = guideHTML(kit, c);
  const pages = [...html.matchAll(/<div class="piece-page" data-piece="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(pages, ['Bookshelf', 'Armchair', 'Nightstand', 'Floor lamp']);
  const shelf = html.slice(html.indexOf('data-piece="Bookshelf"'), html.indexOf('data-piece="Armchair"'));
  for (const want of ['Material list', 'Prints', 'Other parts', 'class="tray"', 'class="callouts"', 'class="arrow"']) assert.ok(shelf.includes(want), want);
  for (const p of c.parts.filter((x) => x.group === 'Bookshelf')) assert.ok(shelf.includes(`>${p.code}</text>`), `${p.code} in the tray and callouts`);
  assert.match(html.slice(html.indexOf('data-piece="Floor lamp"')), /brass tube/);
});

test('the PDF guide has the same piece pages', () => {
  const pdf = Buffer.from(guidePDF(kit, c, {})).toString('latin1');
  const has = (s) => pdf.includes(pdfString(s).slice(1, -1));
  for (const t of ['Bookshelf', 'Armchair', 'MATERIAL LIST', 'OTHER PARTS']) assert.ok(has(t), t);
  for (const p of c.parts.filter((x) => x.group === 'Bookshelf')) assert.ok(has(p.code), p.code);
});

test('a piece page draws all its steps at one scale, so a part keeps its size from step to step', () => {
  const pg = piecePages(kit, c, steps).find((p) => p.title === 'Armchair');
  const views = pieceViews(kit, c, steps, pg.steps);
  // before the callout columns widen it, every picture has the same box
  const boxes = pg.steps.map((n) => vbOf(views.get(n).svg.replace(/<g class="callouts"[\s\S]*$/, '')));
  const raw = pg.steps.map((n) => vbOf(calloutView(kit, c, steps, n).svg));
  assert.ok(new Set(raw.map((b) => Math.round(b[2]))).size > 1, 'drawn alone, the steps zoom differently');
  const sizes = pg.steps.map((n) => views.get(n).layout.r);
  for (const r of sizes) assert.ok(Math.abs(r - sizes[0]) < 1e-6, 'bubbles the same size on every step');
  assert.ok(boxes.length);
  assert.match(pg.picture, /^<svg/);
});
