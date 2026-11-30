// A prism: a flat outline (a circle, an arch, any shape) stood up to a
// height. Card makes it the papercraft way: a side strip curled round, glue
// tabs along its edges folded in, and a cap glued on each end. Board makes it
// a stack of layers cut to the outline (see compilePrism in kit.js).

import { polygonArea, cleanPolygon } from './geometry.js';

/** A prism lower than this many times the cutter's smallest strip is laminated from discs even in card. */
export const STRIP_LEAST = 3;

/** Corners sharper than this (radians of turn) get a fold line on the strip; gentler ones just curve. */
const FOLD_TURN = 0.35;

/** The outline counter-clockwise, with no repeated points. */
export function ccw(outline) {
  const pts = cleanPolygon(outline);
  return polygonArea(pts) < 0 ? [...pts].reverse() : pts;
}

/** Edge lengths of a closed outline, and the running length at each corner. */
function edges(pts) {
  const len = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
  const at = [0];
  for (const l of len) at.push(at.at(-1) + l);
  return { len, at };
}

/** Turn (radians) at corner i of a ccw outline. */
function turn(pts, i) {
  const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
  const d1 = Math.atan2(b[1] - a[1], b[0] - a[0]), d2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let d = d2 - d1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
}

/**
 * The side strip's net, split into as many lengths as `maxLen` (mm) allows.
 * Each length: { polys: [outline], scores, from, to } where from/to is the
 * stretch of the outline's perimeter it wraps. Every length has a glue tab
 * on its far end (it overlaps the next length, the last one the first), and
 * tabs along its top and bottom edges that fold in to hold the caps.
 */
export function prismStrip(outline, h, { tabWidth = 5, maxLen = Infinity, mf = 0 } = {}) {
  const pts = ccw(outline);
  const { at } = edges(pts);
  const L = at.at(-1);
  const tw = Math.max(1, mf, Math.min(tabWidth, h * 0.4, L / 8));
  const count = Math.max(1, Math.ceil(L / Math.max(1, maxLen - tw)));
  const folds = pts.map((_, i) => (turn(pts, i) >= FOLD_TURN ? at[i] : null)).filter((v) => v !== null);
  const out = [];
  for (let s = 0; s < count; s++) {
    const from = (s * L) / count, to = ((s + 1) * L) / count, len = to - from;
    // edge tabs: about 2 tw wide with a gap as wide between, so the strip curls
    const n = Math.max(2, Math.round(len / (3 * tw)));
    const pitch = len / n, wide = pitch * 0.6, inset = Math.max(0, Math.min(tw * 0.5, (wide - mf) / 2));
    const bottom = [], top = [];
    for (let k = 0; k < n; k++) {
      const x0 = k * pitch + (pitch - wide) / 2, x1 = x0 + wide;
      bottom.push([x0, 0], [x0 + inset, -tw], [x1 - inset, -tw], [x1, 0]);
    }
    for (let k = n - 1; k >= 0; k--) {
      const x0 = k * pitch + (pitch - wide) / 2, x1 = x0 + wide;
      top.push([x1, h], [x1 - inset, h + tw], [x0 + inset, h + tw], [x0, h]);
    }
    const end = Math.max(0, Math.min(tw, h - mf));
    const poly = [[0, 0], ...bottom, [len, 0], [len + tw, end * 0.5], [len + tw, h - end * 0.5], [len, h], ...top, [0, h]];
    const scores = [];
    for (let k = 0; k < n; k++) {
      const x0 = k * pitch + (pitch - wide) / 2, x1 = x0 + wide;
      scores.push([[x0, 0], [x1, 0]], [[x0, h], [x1, h]]);
    }
    scores.push([[len, 0], [len, h]]);
    for (const f of folds) if (f > from + 0.5 && f < to - 0.5) scores.push([[f - from, 0], [f - from, h]]);
    out.push({ polys: [cleanPolygon(poly)], scores, from, to });
  }
  return out;
}

/**
 * The prism's faces in its own frame (outline on z = 0, up to z = h):
 * [{ polys, plane, cap?, at }] — a side face per outline edge (`at`: how far
 * round the perimeter it starts), and the two caps.
 */
export function prismFaces(outline, h) {
  const pts = ccw(outline);
  const { len, at } = edges(pts);
  const sides = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    const U = [(q[0] - p[0]) / len[i], (q[1] - p[1]) / len[i], 0];
    return { polys: [[[0, 0], [len[i], 0], [len[i], h], [0, h]]], plane: { o: [p[0], p[1], 0], U, V: [0, 0, 1], n: [U[1], -U[0], 0] }, at: at[i] };
  });
  const flat = [pts.map(([x, y]) => [x, y])];
  return [
    ...sides,
    { polys: flat, plane: { o: [0, 0, h], U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, 1] }, cap: 'top' },
    { polys: flat, plane: { o: [0, 0, 0], U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, -1] }, cap: 'bottom' },
  ];
}
