// Audit 4: geometry problems in single furniture pieces, found in the full
// visual review — parts missing in 3D, shelves overlapping, gaps between
// laminated steps, coplanar tops, slider combinations that build nonsense,
// pieces bigger than their plan box, a lopsided plant outline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, defaultMaterialFor } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { soloKit, attachmentReport } from '../src/build/attach.js';
import { plantPoly } from '../src/pieces/shapes.js';
import { loadPiece } from '../src/pieces/load.js';
import { minJointFeature } from '../src/box.js';

const base = defaultKit();
const BOARDS = base.materials.filter((m) => m.kind === 'board').map((m) => m.id);
const CARDS = ['card110', 'card65'];
const msgs = (c) => c.warnings.map((w) => w.msg);
const sizes = (def) => [
  ['default', {}],
  ['smallest', Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.min]))],
  ['largest', Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.max]))],
];
function compileSolo(type, params = {}, material, scale = 24) {
  const kit = soloKit(base, type, params, material ?? defaultMaterialFor(CATALOG[type], base.materials));
  kit.scale = scale;
  return { kit, c: compileKit(kit) };
}
/** The solid [lo, hi] of one 3D face: its outline pushed back by its thickness. */
function solid(f) {
  const pts = f.polys[0].flatMap((q) => [q, q.map((v, i) => v - f.n[i] * (f.thickness || 0))]);
  return [[0, 1, 2].map((i) => Math.min(...pts.map((q) => q[i]))), [0, 1, 2].map((i) => Math.max(...pts.map((q) => q[i])))];
}
/** [min, max] along axis i of every face of the parts whose name matches re. */
function extentOf(c, re, i) {
  const ids = new Set(c.parts.filter((p) => p.group !== 'Room box' && re.test(p.name)).map((p) => p.id));
  const vals = c.faces3d.filter((f) => ids.has(f.part)).flatMap((f) => { const [lo, hi] = solid(f); return [lo[i], hi[i]]; });
  return [Math.min(...vals), Math.max(...vals)];
}

// ---------------------------------------------------------------- 1. card shelves
test('a card box draws its shelves in 3D, not just on the cut sheet', () => {
  const out = [];
  for (const type of ['bookshelf', 'tvstand', 'lamptable', 'displayshelf', 'shopshelving', 'wallshelf']) {
    for (const m of CARDS) {
      const { c } = compileSolo(type, {}, m);
      const shelves = c.parts.filter((p) => / shelf \d+$/.test(p.name));
      if (!shelves.length) { out.push(`${type} in ${m}: no shelf parts`); continue; }
      for (const p of shelves) {
        const faces = c.faces3d.filter((f) => f.part === p.id);
        if (!faces.length) out.push(`${type} in ${m}: ${p.name} is cut but not drawn`);
        else if (!faces.every((f) => Math.abs(f.n[2]) > 0.99)) out.push(`${type} in ${m}: ${p.name} is not level`);
      }
    }
  }
  assert.deepEqual(out, []);
});

test('a card shelf sits inside its box, between the sides and in front of the back', () => {
  const { c } = compileSolo('bookshelf', {}, 'card110');
  const box = [0, 1].map((i) => extentOf(c, /^Bookshelf (left|right|back|top|bottom|net)/, i));
  const shelf = [0, 1].map((i) => extentOf(c, /shelf 1$/, i));
  assert.ok(shelf.flat().every(Number.isFinite), 'the shelf is drawn');
  for (const i of [0, 1]) assert.ok(shelf[i][0] >= box[i][0] - 0.01 && shelf[i][1] <= box[i][1] + 0.01, `axis ${i}: shelf ${shelf[i]} in box ${box[i]}`);
});

// ---------------------------------------------------------------- 2. wall shelf
/** The z ranges of every level panel (bottom, top, shelves) of the piece. */
function levels(c) {
  const ids = new Set(c.parts.filter((p) => p.group !== 'Room box').map((p) => p.id));
  return c.faces3d.filter((f) => ids.has(f.part) && Math.abs(f.n[2]) > 0.99).map((f) => { const [lo, hi] = solid(f); return [lo[2], hi[2]]; })
    .sort((a, b) => a[0] - b[0]);
}
const MIN_OPENING = 3; // mm: below this an opening reads as a slit

test('shelves never overlap, and every opening between them is at least 3 mm, whatever the height, count, board or scale', () => {
  const out = [];
  for (const scale of [24, 48]) for (const m of [...BOARDS, 'card110']) for (const shelves of [1, 2, 3, 4]) {
    for (let h = 20; h <= 100; h += 3) {
      const { c } = compileSolo('wallshelf', { h, shelves }, m, scale);
      const z = levels(c);
      for (let i = 1; i < z.length; i++) {
        const gap = z[i][0] - z[i - 1][1];
        if (gap < MIN_OPENING - 1e-6) { out.push(`1:${scale} ${m} ${shelves} shelves h ${h}: ${gap.toFixed(2)} mm opening`); break; }
      }
    }
  }
  assert.deepEqual(out.slice(0, 20), []);
});

test('a bookshelf too short for all its shelves keeps the ones that fit, says so, and still spaces them evenly', () => {
  const { c } = compileSolo('bookshelf', { h: 40, shelves: 8 }, 'chip15');
  const shelves = c.parts.filter((p) => /shelf \d+$/.test(p.name));
  assert.ok(shelves.length >= 1 && shelves.length < 8, `${shelves.length} shelves`);
  assert.ok(msgs(c).some((w) => /only \d+ of the 8 shelves/i.test(w)), msgs(c).join('\n'));
  const z = levels(c);
  const gaps = z.slice(1).map((r, i) => r[0] - z[i][1]);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.01, `openings ${gaps.map((g) => g.toFixed(2))}`);
});

test('evenly spaced shelves leave equal openings, allowing for the board they are cut from', () => {
  const { c } = compileSolo('bookshelf', { h: 180, shelves: 3 }, 'chip2');
  const z = levels(c);
  const gaps = z.slice(1).map((r, i) => r[0] - z[i][1]);
  assert.equal(gaps.length, 4);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.01, `openings ${gaps.map((g) => g.toFixed(2))}`);
});

test('a shallow wall shelf made deeper to joint grows into the room, not into the wall', () => {
  const out = [];
  for (const scale of [24, 48]) for (const m of BOARDS) for (const d of [10, 11, 12, 13, 20, 40]) {
    const { c } = compileSolo('wallshelf', { d }, m, scale);
    const back = extentOf(c, /^Wall shelf/, 1)[1];
    const gap = (c.dims.D - c.dims.t) - back;
    if (Math.abs(gap) > 0.01) out.push(`1:${scale} ${m} d ${d}: back ${gap.toFixed(2)} mm ${gap < 0 ? 'into' : 'off'} the wall`);
  }
  assert.deepEqual(out, []);
});

// ---------------------------------------------------------------- 3. step cupboard
test('the step cupboard\'s steps meet side by side, with no gap and no overlap, at every size and board', () => {
  const out = [];
  const def = CATALOG.stepcupboard;
  const cases = [...sizes(def), ['narrow', { w: 100, steps: 6 }], ['narrow 5', { w: 80, steps: 5 }], ['narrow 3', { w: 60, steps: 3 }], ['tall 6', { w: 60, h: 200, steps: 6 }]];
  for (const scale of [24, 48]) for (const [label, params] of cases) for (const m of BOARDS) {
    const { c } = compileSolo('stepcupboard', params, m, scale);
    const n = c.parts.filter((p) => p.group !== 'Room box').reduce((k, p) => Math.max(k, Number(/^Step (\d+)/.exec(p.name)?.[1] || 0)), 0);
    for (let k = 1; k < n; k++) {
      const a = extentOf(c, new RegExp(`^Step ${k} `), 0), b = extentOf(c, new RegExp(`^Step ${k + 1} `), 0);
      const gap = b[0] - a[1];
      if (Math.abs(gap) > 0.01) out.push(`1:${scale} ${label} in ${m}: ${gap > 0 ? 'gap' : 'overlap'} of ${Math.abs(gap).toFixed(2)} mm between steps ${k} and ${k + 1}`);
    }
  }
  assert.deepEqual(out, []);
});

test('a laminated block wedged between two parts says it runs into them, not that they move apart', () => {
  const def = loadPiece({
    id: 'audit4wedge', label: 'Wedge test', theme: 'Test', placement: 'floor', mat: 'board',
    params: [{ key: 'w', label: 'Width', type: 'number', min: 10, max: 100, unit: 'cm' }],
    defaults: { w: 50 },
    size: ['w', 'w', 'w'],
    components: [
      { kind: 'box', name: 'Left', size: [20, 20, 20], faces: 'all', at: [0, 0, 0] },
      { kind: 'box', name: 'Middle', size: [2.6, 20, 20], faces: 'all', at: [20, 0, 0] },
      { kind: 'box', name: 'Right', size: [20, 20, 20], faces: 'all', at: [22.6, 0, 0] },
    ],
  });
  CATALOG.audit4wedge = def;
  try {
    const { c } = compileSolo('audit4wedge', {}, 'chip15');
    const w = msgs(c).find((x) => /Middle is 3\.0 mm thick/.test(x));
    assert.ok(w, msgs(c).join('\n'));
    assert.doesNotMatch(w, /further apart/);
    assert.match(w, /runs? into/);
  } finally {
    delete CATALOG.audit4wedge;
  }
});

// ---------------------------------------------------------------- 4. lamp table
test('the lamp table\'s round top is paper with real thickness, lying on the square top, not in it', () => {
  for (const m of BOARDS) {
    const { kit, c } = compileSolo('lamptable', {}, m);
    const round = c.parts.find((p) => p.name === 'Round top');
    const mat = kit.materials.find((x) => x.id === round.material);
    assert.notEqual(mat.kind, 'board', `the round top is cut from ${mat.name}`);
    const faces = c.faces3d.filter((f) => f.part === round.id);
    assert.ok(faces.length && faces.every((f) => f.thickness > 0), 'the round top has thickness');
    const top = extentOf(c, /^Lamp table top$/, 2);
    const rt = extentOf(c, /^Round top$/, 2);
    assert.ok(rt[0] >= top[1] - 0.01, `round top ${rt} sits on the square top ${top}`);
    assert.ok(rt[0] <= top[1] + 0.01, `round top ${rt} touches the square top ${top}`);
    const [r] = attachmentReport(kit, c);
    assert.deepEqual(r.floating, []);
  }
});

test('the window seat cushion is a felt pad with thickness on the seat', () => {
  const { kit, c } = compileSolo('windowseat');
  const cushion = c.parts.find((p) => p.name === 'Cushion');
  assert.equal(cushion.material, 'felt');
  const seat = extentOf(c, /^Window seat/, 2), pad = extentOf(c, /^Cushion$/, 2);
  assert.ok(pad[1] - pad[0] >= 0.9, `cushion ${(pad[1] - pad[0]).toFixed(2)} mm thick`);
  assert.ok(Math.abs(pad[0] - seat[1]) < 0.01, `cushion ${pad} on the seat ${seat}`);
  const [r] = attachmentReport(kit, c);
  assert.deepEqual(r.floating, []);
});

// ---------------------------------------------------------------- 5. parameter ranges
/** Every combination of each number slider at its min or max. */
function corners(def) {
  const keys = def.params.filter((q) => q.type === 'number').map((q) => q.key);
  const out = [];
  for (let m = 0; m < 1 << keys.length; m++) {
    const raw = { ...def.defaults };
    keys.forEach((k, i) => { const q = def.params.find((x) => x.key === k); raw[k] = m & (1 << i) ? q.max : q.min; });
    out.push(raw);
  }
  return out;
}
const S = 10 / 24;
function built(type, raw, t = 1.5) {
  const def = CATALOG[type];
  const p = Object.fromEntries(def.params.map((q) => [q.key, q.unit === 'cm' ? raw[q.key] * S : raw[q.key]]));
  const comps = def.build(p, { t, mf: 3, board: true });
  const by = (name) => comps.find((x) => x.name === name);
  const top = (cmp) => (cmp.kind === 'box' ? cmp.at[2] + cmp.size[2] : Math.max(...cmp.polys[0].map((q) => q[1])) + (cmp.plane?.o?.[2] || 0));
  return { p, comps, by, top, size: def.size(p) };
}

test('every slider combination gives sensible seating: arms above the seat, the back above the arms', () => {
  const out = [];
  const checks = {
    sofa: { seat: ['Seat'], arms: ['Left arm', 'Right arm'], back: ['Back'] },
    armchair: { seat: ['Seat'], arms: ['Left arm', 'Right arm'], back: ['Back'] },
    loveseat: { seat: ['Seat'], arms: ['Left arm', 'Right arm'], back: ['Back'] },
    cornersofa: { seat: ['Long seat', 'Return seat'], arms: ['Right arm', 'Front arm'], back: ['Long back', 'Side back'] },
  };
  for (const [type, ch] of Object.entries(checks)) for (const raw of corners(CATALOG[type])) {
    const { by, top, size } = built(type, raw);
    const seat = Math.max(...ch.seat.map((n) => top(by(n))));
    const arms = Math.min(...ch.arms.map((n) => top(by(n))));
    const back = Math.min(...ch.back.map((n) => top(by(n))));
    const tag = `${type} ${JSON.stringify(raw)}`;
    if (arms < seat * 1.2 - 1e-6) out.push(`${tag}: arms ${arms.toFixed(1)} mm, seat ${seat.toFixed(1)}`);
    if (back < arms * 1.15 - 1e-6) out.push(`${tag}: back ${back.toFixed(1)} mm, arms ${arms.toFixed(1)}`);
    if (Math.abs(size[2] - Math.max(back, arms)) > 1e-6) out.push(`${tag}: size says ${size[2].toFixed(1)} mm tall, built ${Math.max(back, arms).toFixed(1)}`);
  }
  for (const raw of corners(CATALOG.chair)) {
    const { by, top, size } = built('chair', raw);
    const seat = top(by('Seat')), back = top(by('Backrest'));
    if (back < seat * 1.4 - 1e-6) out.push(`chair ${JSON.stringify(raw)}: back ${back.toFixed(1)} mm, seat ${seat.toFixed(1)}`);
    if (Math.abs(size[2] - Math.max(seat, back)) > 1e-6) out.push(`chair ${JSON.stringify(raw)}: size ${size[2]} vs ${back}`);
  }
  for (const raw of corners(CATALOG.bed)) {
    const { by, top, size } = built('bed', raw);
    const bed = top(by('Mattress')), head = top(by('Headboard'));
    if (head < bed * 1.5 - 1e-6) out.push(`bed ${JSON.stringify(raw)}: headboard ${head.toFixed(1)} mm, base ${bed.toFixed(1)}`);
    if (Math.abs(size[2] - Math.max(bed, head)) > 1e-6) out.push(`bed ${JSON.stringify(raw)}: size ${size[2]} vs ${head}`);
  }
  assert.deepEqual(out, []);
});

test('a bunk bed always leaves room between its decks and has guard rails on the top bunk', () => {
  const out = [];
  for (const raw of corners(CATALOG.bunkbed)) {
    const { by, top, size, p, comps } = built('bunkbed', raw);
    const lower = top(by('Lower deck')), upper = by('Upper deck');
    const clear = upper.at[2] - lower;
    const tag = `bunkbed ${JSON.stringify(raw)}`;
    if (clear < 0.25 * p.d - 1e-6) out.push(`${tag}: ${(clear / S).toFixed(0)} cm between the decks`);
    const ends = comps.filter((x) => /end$/.test(x.name));
    const endTop = Math.min(...ends.map((e) => top(e)));
    const rails = comps.filter((x) => /guard rail/i.test(x.name));
    if (rails.length !== 2) out.push(`${tag}: ${rails.length} guard rails`);
    for (const r of rails) {
      const lo = Math.min(...r.polys[0].map((q) => q[1])) + r.plane.o[2];
      if (Math.abs(lo - top(upper)) > 1e-6) out.push(`${tag}: ${r.name} starts at ${lo.toFixed(1)}, deck top ${top(upper).toFixed(1)}`);
      if (top(r) > endTop + 1e-6) out.push(`${tag}: ${r.name} stands above the ends`);
    }
    if (endTop < top(upper) + 0.15 * p.d - 1e-6) out.push(`${tag}: ends only ${((endTop - top(upper)) / S).toFixed(0)} cm above the top deck`);
    if (Math.abs(size[2] - endTop) > 1e-6) out.push(`${tag}: size says ${size[2].toFixed(1)} mm tall, ends ${endTop.toFixed(1)}`);
  }
  assert.deepEqual(out, []);
  for (const [label, params] of sizes(CATALOG.bunkbed)) {
    const { kit, c } = compileSolo('bunkbed', params);
    const [r] = attachmentReport(kit, c);
    assert.deepEqual(r.floating.map((x) => x.name), [], label);
    assert.deepEqual(r.crossings, [], label);
  }
});

test('an overhang never eats most of a counter\'s body', () => {
  const out = [];
  for (const [type, body] of [['island', 'Island'], ['barcounter', 'Bar counter']]) for (const raw of corners(CATALOG[type])) {
    const { by, p } = built(type, raw);
    if (by(body).size[1] < 0.6 * p.d - 1e-6) out.push(`${type} ${JSON.stringify(raw)}: body ${(by(body).size[1] / S).toFixed(0)} cm deep of ${raw.d}`);
  }
  assert.deepEqual(out, []);
});

// ---------------------------------------------------------------- 6. footprints
const PLAN_WARNING = /bigger than its .* plan size/;

test('every catalogue piece at its default size and material fits its plan size', () => {
  const out = [];
  for (const type of Object.keys(CATALOG)) {
    const { c } = compileSolo(type);
    for (const w of msgs(c)) if (PLAN_WARNING.test(w)) out.push(w);
  }
  assert.deepEqual(out, []);
});

/** Floor pieces whose parts must stay in the plan box at every size (the box is never grown to joint them). */
test('fireplace, potted plant and coat stand stay inside their plan box at every size, at 1:24 and 1:48', () => {
  const out = [];
  for (const type of ['fireplace', 'plant', 'coatrack']) for (const scale of [24, 48]) for (const [label, params] of sizes(CATALOG[type])) {
    const { c } = compileSolo(type, params, undefined, scale);
    for (const w of msgs(c)) if (PLAN_WARNING.test(w)) out.push(`1:${scale} ${label}: ${w}`);
  }
  assert.deepEqual(out, []);
});

test('a little plant cut from board keeps a pot, not a tray', () => {
  for (const m of BOARDS) {
    const { c } = compileSolo('littleplant', {}, m);
    const x = extentOf(c, /^Pot/, 0), z = extentOf(c, /^Pot/, 2);
    assert.ok(z[1] - z[0] >= 0.6 * (x[1] - x[0]), `${m}: pot ${(x[1] - x[0]).toFixed(1)} wide, ${(z[1] - z[0]).toFixed(1)} tall`);
  }
});

// ---------------------------------------------------------------- 7. plant outline
test('plantPoly is mirror-symmetric for every lobe count, whole or half', () => {
  for (const lobes of [2.5, 3, 3.5, 4, 5.5, 9.5]) {
    const pts = plantPoly(40, 30, lobes);
    const xs = pts.map((q) => q[0]);
    const left = 20 - Math.min(...xs), right = Math.max(...xs) - 20;
    assert.ok(Math.abs(left - right) < 1e-6, `${lobes} lobes: reaches ${left.toFixed(3)} left, ${right.toFixed(3)} right`);
    // every point has its mirror image in the outline
    for (const [x, y] of pts) assert.ok(pts.some(([u, v]) => Math.abs(u - (40 - x)) < 1e-6 && Math.abs(v - y) < 1e-6), `${lobes}: no mirror of ${x}, ${y}`);
  }
});

test('a whole-lobed plant outline is unchanged by the symmetry fix', () => {
  // the right half is what the outline always was
  const pts = plantPoly(40, 30, 4);
  const n = 160;
  pts.forEach(([x, y], i) => {
    const a = (i / n) * Math.PI * 2;
    const r = 0.62 + 0.38 * Math.abs(Math.cos(4 * a));
    assert.ok(Math.abs(x - (20 + Math.cos(a) * 20 * r)) < 1e-9 && Math.abs(y - (30 * 0.55 + Math.sin(a) * 30 * 0.45 * r)) < 1e-9, `point ${i}`);
  });
});

// ---------------------------------------------------------------- 8. strip tolerance
test('the fire screen at its widest has no thin-strip warning for a frame exactly as wide as the blade allows', () => {
  for (const scale of [24, 48]) {
    const { c } = compileSolo('firescreen', { w: 120 }, 'card110', scale);
    assert.deepEqual(msgs(c).filter((w) => /strip/.test(w)), [], `1:${scale}`);
  }
  // a real thin strip still warns: 1.45 mm against the fine blade's 1.5
  CATALOG.audit4strip = loadPiece({
    id: 'audit4strip', label: 'Strip test', theme: 'Test', placement: 'wall', mat: 'card',
    params: [{ key: 'w', label: 'Width', type: 'number', min: 10, max: 100, unit: 'cm' }],
    defaults: { w: 50 }, size: [20, 0, 20],
    components: [{ kind: 'flat', name: 'Card', wall: true, surface: true, polys: [{ rect: [0, 0, 20, 20] }, { rect: [1.45, 5, 10, 10] }] }],
  });
  try {
    const { c } = compileSolo('audit4strip', {}, 'card110');
    assert.equal(minJointFeature(c.machine, base.materials.find((m) => m.id === 'card110')), 1.5);
    assert.ok(msgs(c).some((w) => /Card .* strip/.test(w)), msgs(c).join('\n'));
  } finally {
    delete CATALOG.audit4strip;
  }
});
