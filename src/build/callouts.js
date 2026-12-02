// Code callouts on the exploded views, like a boxed kit's instructions: a
// bubble with each moving part's code (K5) beside the picture, with a leader
// line to the part. Bubbles sit in a column on the left or right of the
// picture (whichever side the part is on) so they never cover the drawing.
//
// Also the "!" notes: a part with a mirror-image twin in the same piece (a
// left and a right side, say) can go in the wrong way round, so the step says
// which is which and the guide zooms in on it.

import { viewBasis } from '../preview3d.js';
import { codeOf } from '../codes.js';
import { buildSteps } from './steps.js';
import { explodedFaces, explodedSVGOf } from './exploded.js';

const INK = '#24190e';
const f2 = (v) => (Math.round(v * 100) / 100).toString();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const escText = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Where each moving cut part lands in the picture: [{ id, x, y }] in viewBox units. */
export function partPoints(faces, { yaw = -32, pitch = 26 } = {}) {
  const { right, up } = viewBasis(yaw, pitch);
  const acc = new Map();
  for (const f of faces) {
    if (!f.moving || typeof f.part !== 'number') continue; // bought rods have no code
    const a = acc.get(f.part) || { n: 0, x: 0, y: 0 };
    for (const p of f.polys[0]) { a.x += dot(p, right); a.y -= dot(p, up); a.n++; }
    acc.set(f.part, a);
  }
  return [...acc].map(([id, a]) => ({ id, x: a.x / a.n, y: a.y / a.n }));
}

/** Move sorted values apart so neighbours are at least `gap` apart, kept inside [lo, hi] while they fit. */
function spread(ys, gap, lo, hi) {
  const out = ys.slice();
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], i ? out[i - 1] + gap : lo);
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i], i === out.length - 1 ? hi : out[i + 1] - gap);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], i ? out[i - 1] + gap : lo); // too many to fit: run on past hi
  return out;
}

/**
 * Lay the callouts out round a picture with viewBox `vb` ([x, y, w, h]).
 * Returns { vb (widened for the bubble columns), r, callouts: [{ id, code,
 * x, y (the part), bx, by (the bubble's centre) }] }.
 */
export function layoutCallouts(points, vb, codeFor) {
  const [x, y, w, h] = vb;
  const r = Math.max(w, h) * 0.052;
  const cx = x + w / 2;
  const sides = { left: [], right: [] };
  for (const p of points) sides[p.x < cx ? 'left' : 'right'].push(p);
  const callouts = [];
  for (const [side, list] of Object.entries(sides)) {
    list.sort((a, b) => a.y - b.y || a.x - b.x);
    const ys = spread(list.map((p) => p.y), 2.4 * r, y + r, y + h - r);
    const bx = side === 'left' ? x - 1.6 * r : x + w + 1.6 * r;
    list.forEach((p, i) => callouts.push({ id: p.id, code: codeFor(p.id), x: p.x, y: p.y, bx, by: ys[i] }));
  }
  const pad = 3.2 * r;
  const top = Math.min(y, ...callouts.map((c) => c.by - 1.3 * r)), bottom = Math.max(y + h, ...callouts.map((c) => c.by + 1.3 * r));
  return { vb: [x - pad, top, w + 2 * pad, bottom - top], r, callouts };
}

/** The bubbles and leader lines, as SVG in the picture's own units. */
export function calloutMarkup({ r, callouts }) {
  return `<g class="callouts" font-family="IBM Plex Mono, ui-monospace, Menlo, monospace" font-weight="600">${callouts.map((c) => {
    const dx = c.x - c.bx, dy = c.y - c.by, len = Math.hypot(dx, dy) || 1;
    const ex = c.bx + (dx / len) * r, ey = c.by + (dy / len) * r;
    const size = r * (c.code.length > 3 ? 0.78 : 0.95);
    return `<g class="callout" data-part="${c.id}"><line x1="${f2(ex)}" y1="${f2(ey)}" x2="${f2(c.x)}" y2="${f2(c.y)}" stroke="${INK}" stroke-width="${f2(r * 0.09)}"/>`
      + `<circle cx="${f2(c.x)}" cy="${f2(c.y)}" r="${f2(r * 0.16)}" fill="${INK}"/>`
      + `<circle cx="${f2(c.bx)}" cy="${f2(c.by)}" r="${f2(r)}" fill="#ffffff" stroke="${INK}" stroke-width="${f2(r * 0.12)}"/>`
      + `<text x="${f2(c.bx)}" y="${f2(c.by)}" font-size="${f2(size)}" fill="${INK}" text-anchor="middle" dominant-baseline="central">${escText(c.code)}</text></g>`;
  }).join('')}</g>`;
}

const viewBoxOf = (svg) => (svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 10 10').split(/\s+/).map(Number);

/**
 * The step's exploded view with its parts called out by code. Returns
 * { svg, layout } or null when the step has no picture. `layout` carries the
 * callouts for the PDF, which draws them itself.
 */
export function calloutView(kit, compiled, steps = buildSteps(kit, compiled), n, opts = {}) {
  const step = steps.find((s) => s.n === n);
  const faces = opts.faces ?? (step ? explodedFaces(kit, compiled, steps, n, opts.graph, opts.owners) : []);
  let svg = opts.svg !== undefined ? opts.svg : step ? explodedSVGOf(faces, step, opts) : null;
  if (!svg) return null;
  if (opts.frame) { // at least frame[0] × frame[1], round the same centre: every step of a piece at one scale
    const [x, y, w, h] = viewBoxOf(svg), W = Math.max(w, opts.frame[0]), H = Math.max(h, opts.frame[1]);
    svg = svg.replace(/viewBox="[^"]+"/, `viewBox="${[x + w / 2 - W / 2, y + h / 2 - H / 2, W, H].map(f2).join(' ')}"`);
  }
  if (step.kind === 'place') return { svg, layout: null }; // the whole piece moves: the step names it
  const points = partPoints(faces, { yaw: opts.yaw ?? -32, pitch: opts.pitch ?? 26 });
  if (!points.length) return { svg, layout: null };
  const layout = layoutCallouts(points, viewBoxOf(svg), (id) => codeOf(compiled, id));
  const out = svg
    .replace(/viewBox="[^"]+"/, `viewBox="${layout.vb.map(f2).join(' ')}"`)
    .replace(/<\/svg>$/, `${calloutMarkup(layout)}</svg>`);
  return { svg: out, layout };
}

/**
 * The exploded views of a piece's steps (numbers `ns`), all drawn at one
 * scale: each picture's box is as big as the biggest of them, so a part is
 * the same size from step to step. Map of n → calloutView.
 */
export function pieceViews(kit, compiled, steps, ns, opts = {}) {
  const drawn = new Map(), out = new Map();
  let W = 0, H = 0;
  for (const n of ns) {
    const step = steps.find((s) => s.n === n);
    const faces = step ? explodedFaces(kit, compiled, steps, n, opts.graph, opts.owners) : [];
    const svg = step ? explodedSVGOf(faces, step, opts) : null;
    drawn.set(n, { faces, svg });
    if (!svg) continue;
    const [, , w, h] = viewBoxOf(svg);
    W = Math.max(W, w); H = Math.max(H, h);
  }
  for (const n of ns) out.set(n, calloutView(kit, compiled, steps, n, { ...opts, ...drawn.get(n), frame: [W, H] }));
  return out;
}

/** The same picture cropped to a circle-sized square round (x, y): the "!" zoom. */
export function zoomSVG(svg, x, y, size) {
  return svg
    .replace(/viewBox="[^"]+"/, `viewBox="${f2(x - size / 2)} ${f2(y - size / 2)} ${f2(size)} ${f2(size)}"`)
    .replace(/<g class="callouts"[\s\S]*<\/g><\/svg>$/, '</svg>')
    .replace('class="scene-svg exploded"', 'class="scene-svg exploded zoom"')
    .replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true"'); // a close-up of the picture beside it; the note says what to check
}

// ------------------------------------------------------------ mirror twins

/** Every ring's corners under transform t, moved to touch 0,0, rounded to 0.05 mm, as one comparable string. */
function shapeKey(polys, t) {
  const pts = polys.map((ring) => ring.map(t));
  let x0 = Infinity, y0 = Infinity;
  for (const ring of pts) for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); }
  const q = (v) => Math.round(v * 20);
  return pts.map((ring) => ring.map(([x, y]) => `${q(x - x0)},${q(y - y0)}`).sort().join(';')).sort().join('|');
}
const TURNS = [([x, y]) => [x, y], ([x, y]) => [-y, x], ([x, y]) => [-x, -y], ([x, y]) => [y, -x]];
const FLIPS = TURNS.map((t) => ([x, y]) => t([-x, y]));

/** Are a and b the same outline only when one is turned over? (a left and a right side) */
export function mirrorTwins(a, b) {
  if (Math.abs(a.w * a.h - b.w * b.h) > 0.01 * a.w * a.h + 0.01) return false;
  const key = shapeKey(a.polys, TURNS[0]);
  if (TURNS.some((t) => shapeKey(b.polys, t) === key)) return false; // the same part, just turned
  return FLIPS.some((t) => shapeKey(b.polys, t) === key);
}

/**
 * "!" notes for a step: for each part in it with a mirror twin in the same
 * piece, [{ id, twin, text }]. Each pair is noted once, at the step that uses
 * the first of the two.
 */
export function mirrorNotes(compiled, steps, n) {
  const step = steps.find((s) => s.n === n);
  if (!step || step.kind === 'info' || step.kind === 'place') return [];
  const byId = new Map(compiled.parts.map((p) => [p.id, p]));
  const firstUse = new Map();
  for (const s of steps) if (s.kind !== 'place') for (const id of s.parts) if (!firstUse.has(id)) firstUse.set(id, s.n);
  const notes = [];
  for (const id of step.parts) {
    const p = byId.get(id);
    if (!p || p.polys.length === 0) continue;
    for (const q of compiled.parts) {
      if (q.id === id || q.group !== p.group || q.material !== p.material) continue;
      const qn = firstUse.get(q.id) ?? Infinity;
      if (qn < n || (qn === n && q.id < id)) continue; // the pair was noted at its twin's (earlier) step
      if (!mirrorTwins(p, q)) continue;
      const a = codeOf(compiled, id), b = codeOf(compiled, q.id);
      notes.push({ id, twin: q.id, text: `${a} and ${b} are mirror images. Check which side each one goes on, as drawn, before you glue.` });
    }
  }
  return notes;
}
