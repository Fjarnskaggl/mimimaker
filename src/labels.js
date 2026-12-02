// Part number placement and a tiny single-stroke (7-segment) digit font so
// part numbers can be drawn with a Cricut pen.

import { distToSegment, pointInPolygon } from './geometry.js';

/**
 * Work done by labelAnchor, for the compile-speed budget (test/perf-budget):
 * point–edge tests, counted the same way whether they test "inside?" or measure
 * a distance. Deterministic, unlike a timing.
 */
export const labelWork = { edgeTests: 0 };

/**
 * Find a spot well inside the part (away from edges and holes) for its label.
 * Tries a 13×13 grid and keeps the point farthest from any edge, preferring
 * central spots when distances tie. This runs for every part on every
 * compile, so it is written for speed: grid points are tried centre-first and
 * a point stops measuring as soon as it can no longer win. The answer is the
 * same as measuring every point fully in row order.
 */
export function labelAnchor(part, text = String(part.id)) {
  const segs = edgeList(part.polys);
  // a part with thousands of edges (a facade full of windows): look only at the edges near each point
  const index = segs.length / 4 > INDEX_FROM ? segIndex(segs, part.w, part.h) : null;
  const N = 13;
  const xs = Array.from({ length: N }, (_, i) => ((i + 0.5) / N) * part.w);
  const ys = Array.from({ length: N }, (_, j) => ((j + 0.5) / N) * part.h);
  const inside = insideGrid(part.polys, xs, ys);
  const cx = part.w / 2, cy = part.h / 2;
  let best = null;
  for (const k of centreFirst(N)) {
    if (!inside[k]) continue;
    const p = [xs[Math.floor(k / N)], ys[k % N]];
    const centrePull = 0.001 * Math.hypot(p[0] - cx, p[1] - cy);
    // score = d - centrePull; ties go to the earlier point in row order
    const d = (index ? distIndexed : distAtLeast)(p, index || segs, best ? best.score + centrePull : -Infinity);
    if (d < 0) continue;
    const score = d - centrePull;
    if (!best || score > best.score || (score === best.score && k < best.k)) best = { x: p[0], y: p[1], d, score, k };
  }
  if (!best) best = { x: part.w / 2, y: part.h / 2, d: 2 };
  const size = anchorSize(best.d, text.length);
  return { x: best.x, y: best.y, size, d: best.d };
}

/** The size labelAnchor gives `chars` characters with `d` mm of clearance round the spot. */
const anchorSize = (d, chars) => Math.max(LABEL_MIN, Math.min(5, d * 1.3, (1.8 * d) / (chars * 0.75)));

/** The tallest number a pen draws (svg.js, laser.js), and the smallest labelAnchor picks. */
export const PEN_LABEL_MAX = 4;
export const LABEL_MIN = 1.2;
const PEN_HALF_WIDTH = 0.15; // half the 0.3 mm pen line

/** The box strokeText(text, x, y, size) draws in, widened by half the pen line. */
export function labelBox(text, x, y, size) {
  const n = text.length;
  const w = n * size * 0.5 + (n - 1) * size * 0.28;
  const p = PEN_HALF_WIDTH;
  return [x - w / 2 - p, y - size / 2 - p, x + w / 2 + p, y + size / 2 + p];
}

/** Does segment a–b touch the box [x0, y0, x1, y1]? (Liang–Barsky clipping) */
function segTouchesBox(ax, ay, bx, by, [x0, y0, x1, y1]) {
  const dx = bx - ax, dy = by - ay;
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

/**
 * Is the pen-drawn number for `label` wholly on the part: its stroke box
 * clear of the outline and of every hole?
 */
export function labelFits(part, label, text = String(part.id)) {
  const size = Math.min(label.size, PEN_LABEL_MAX);
  const box = labelBox(text, label.x, label.y, size);
  for (const poly of part.polys) for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (segTouchesBox(a[0], a[1], b[0], b[1], box)) return false;
  }
  // no edge meets the box, so it is all on one side of each: check its centre
  const [outer, ...holes] = part.polys;
  const c = [label.x, label.y];
  return pointInPolygon(c, outer) && !holes.some((h) => pointInPolygon(c, h));
}

/**
 * The label a part gets: labelAnchor's spot and size, smaller (down to the
 * minimum) if that is what it takes to stay on the part, or marked
 * { fits: false } for the cut files to leave off when even the minimum
 * size runs past an edge or into a hole. Labels that fit are labelAnchor's.
 */
export function partLabel(part, text = String(part.id)) {
  const label = labelAnchor(part, text);
  if (labelFits(part, label, text)) return label;
  if (label.size > LABEL_MIN && labelFits(part, { ...label, size: LABEL_MIN }, text)) return { ...label, size: LABEL_MIN };
  return { ...label, fits: false };
}

/**
 * The label for new text at the spot partLabel already found (the spot
 * doesn't depend on the text, only the size does): used when a part gets
 * its code after the sheets are laid out, without searching again.
 */
export function relabel(part, label, text) {
  if (!label || label.d == null) return partLabel(part, text);
  const sized = { x: label.x, y: label.y, size: anchorSize(label.d, text.length), d: label.d };
  if (labelFits(part, sized, text)) return sized;
  if (sized.size > LABEL_MIN && labelFits(part, { ...sized, size: LABEL_MIN }, text)) return { ...sized, size: LABEL_MIN };
  return { ...sized, fits: false };
}

/**
 * Which grid points (index i * ys.length + j) are inside the outline and
 * outside its holes: pointInPolygon() for each, but one pass per row.
 */
function insideGrid([outer, ...holes], xs, ys) {
  const n = ys.length;
  const out = new Uint8Array(xs.length * n);
  const crossings = (poly, y) => {
    const c = [];
    labelWork.edgeTests += poly.length;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y) c.push(((xj - xi) * (y - yi)) / (yj - yi) + xi); // as pointInPolygon()
    }
    return c;
  };
  const odd = (c, x) => { labelWork.edgeTests += c.length; let k = 0; for (const v of c) if (x < v) k++; return k % 2 === 1; };
  for (let j = 0; j < n; j++) {
    const y = ys[j];
    const o = crossings(outer, y);
    if (!o.length) continue;
    const hs = holes.map((h) => crossings(h, y)).filter((c) => c.length);
    for (let i = 0; i < xs.length; i++) {
      if (odd(o, xs[i]) && !hs.some((c) => odd(c, xs[i]))) out[i * n + j] = 1;
    }
  }
  return out;
}

/** Every edge of the outlines as [ax, ay, bx, by, …]. */
function edgeList(polys) {
  let n = 0;
  for (const poly of polys) n += poly.length;
  const out = new Float64Array(n * 4);
  let o = 0;
  for (const poly of polys) for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    out[o++] = a[0]; out[o++] = a[1]; out[o++] = b[0]; out[o++] = b[1];
  }
  return out;
}

/** Grid indexes (i * n + j) ordered by distance from the middle: good spots are found first. */
const orders = new Map();
function centreFirst(n) {
  if (!orders.has(n)) {
    const m = (n - 1) / 2;
    const ks = Array.from({ length: n * n }, (_, k) => k);
    const r = (k) => (Math.floor(k / n) - m) ** 2 + ((k % n) - m) ** 2;
    orders.set(n, ks.sort((a, b) => r(a) - r(b) || a - b));
  }
  return orders.get(n);
}

const segDist2 = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
};

/**
 * Distance from p to the nearest edge, exactly as distToPolys measures it, or
 * -1 once it is certain to be below `floor` (the point can't win then).
 */
function distAtLeast([px, py], segs, floor) {
  // squared distances are cheap; stop early with a margin so rounding can't
  // reject a point that hypot() would have scored at or above the floor
  const stop = floor > 0 ? floor * floor * (1 - 1e-9) : -1;
  let min2 = Infinity;
  for (let o = 0; o < segs.length; o += 4) {
    const d2 = segDist2(px, py, segs[o], segs[o + 1], segs[o + 2], segs[o + 3]);
    if (d2 < min2) {
      min2 = d2;
      if (min2 < stop) { labelWork.edgeTests += o / 4 + 1; return -1; }
    }
  }
  // the exact value: hypot() of the nearest edges, as distToPolys() reports it
  labelWork.edgeTests += segs.length / 2; // both passes
  let d = Infinity;
  const near = min2 * (1 + 1e-9) + 1e-300;
  for (let o = 0; o < segs.length; o += 4) {
    if (segDist2(px, py, segs[o], segs[o + 1], segs[o + 2], segs[o + 3]) <= near) {
      d = Math.min(d, distToSegment([px, py], [segs[o], segs[o + 1]], [segs[o + 2], segs[o + 3]]));
    }
  }
  return d;
}

const INDEX_FROM = 1500; // edges

/** The edges in a uniform grid of cells (about four edges a cell), each in every cell its box touches. */
function segIndex(segs, W, H) {
  const n = segs.length / 4;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let o = 0; o < segs.length; o += 2) {
    x0 = Math.min(x0, segs[o]); x1 = Math.max(x1, segs[o]);
    y0 = Math.min(y0, segs[o + 1]); y1 = Math.max(y1, segs[o + 1]);
  }
  const w = Math.max(x1 - x0, W, 1e-6), h = Math.max(y1 - y0, H, 1e-6);
  const cs = Math.max(Math.sqrt((w * h * 4) / n), Math.max(w, h) / 1024);
  const nx = Math.floor(w / cs) + 1, ny = Math.floor(h / cs) + 1;
  const cells = Array.from({ length: nx * ny }, () => []);
  const cx = (x) => Math.max(0, Math.min(nx - 1, Math.floor((x - x0) / cs)));
  const cy = (y) => Math.max(0, Math.min(ny - 1, Math.floor((y - y0) / cs)));
  for (let o = 0; o < segs.length; o += 4) {
    for (let j = cy(Math.min(segs[o + 1], segs[o + 3])), j1 = cy(Math.max(segs[o + 1], segs[o + 3])); j <= j1; j++) {
      for (let i = cx(Math.min(segs[o], segs[o + 2])), i1 = cx(Math.max(segs[o], segs[o + 2])); i <= i1; i++) cells[j * nx + i].push(o);
    }
  }
  return { segs, cells, nx, ny, cs, cx, cy, seen: new Int32Array(n).fill(-1), stamp: 0 };
}

/**
 * distAtLeast over the edges near p only: rings of cells round p's cell, out
 * until no edge further out could be nearer. The same answer, exactly.
 */
function distIndexed([px, py], ix, floor) {
  const { segs, cells, nx, ny, cs, cx, cy, seen } = ix;
  const me = ++ix.stamp;
  const stop = floor > 0 ? floor * floor * (1 - 1e-9) : -1;
  const ci = cx(px), cj = cy(py);
  const maxR = Math.max(ci, nx - 1 - ci, cj, ny - 1 - cj);
  let min2 = Infinity, tests = 0;
  const near = [];
  for (let r = 0; r <= maxR; r++) {
    for (let j = cj - r; j <= cj + r; j++) {
      if (j < 0 || j >= ny) continue;
      const edge = j === cj - r || j === cj + r;
      for (let i = ci - r; i <= ci + r; i += edge ? 1 : 2 * r || 1) {
        if (i < 0 || i >= nx) continue;
        for (const o of cells[j * nx + i]) {
          if (seen[o / 4] === me) continue;
          seen[o / 4] = me;
          tests++;
          const d2 = segDist2(px, py, segs[o], segs[o + 1], segs[o + 2], segs[o + 3]);
          near.push(o, d2);
          if (d2 < min2) {
            min2 = d2;
            if (min2 < stop) { labelWork.edgeTests += tests; return -1; }
          }
        }
      }
    }
    // anything in a further ring is at least r cells away
    const reach = r * cs;
    if (min2 < Infinity && Math.sqrt(min2) * (1 + 1e-6) < reach) break;
  }
  labelWork.edgeTests += tests * 2;
  let d = Infinity;
  const nearest = min2 * (1 + 1e-9) + 1e-300;
  for (let k = 0; k < near.length; k += 2) {
    if (near[k + 1] <= nearest) { const o = near[k]; d = Math.min(d, distToSegment([px, py], [segs[o], segs[o + 1]], [segs[o + 2], segs[o + 3]])); }
  }
  return d;
}

const SEG = {
  a: [[0, 1], [1, 1]], b: [[1, 1], [1, 0.5]], c: [[1, 0.5], [1, 0]], d: [[0, 0], [1, 0]],
  e: [[0, 0], [0, 0.5]], f: [[0, 0.5], [0, 1]], g: [[0, 0.5], [1, 0.5]],
};
const DIGITS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };

// Capital letters for sheet codes (K5): single-stroke polylines in the same
// box as the digits (0–1 across, 0–1 up), so a pen draws a code in one pass.
const LETTERS = {
  A: [[[0, 0], [0, 0.75], [0.5, 1], [1, 0.75], [1, 0]], [[0, 0.5], [1, 0.5]]],
  B: [[[0, 0], [0, 1], [0.75, 1], [1, 0.85], [1, 0.65], [0.75, 0.5], [0, 0.5]], [[0.75, 0.5], [1, 0.35], [1, 0.15], [0.75, 0], [0, 0]]],
  C: [[[1, 1], [0, 1], [0, 0], [1, 0]]],
  D: [[[0, 0], [0, 1], [0.6, 1], [1, 0.7], [1, 0.3], [0.6, 0], [0, 0]]],
  E: [[[1, 1], [0, 1], [0, 0], [1, 0]], [[0, 0.5], [0.75, 0.5]]],
  F: [[[1, 1], [0, 1], [0, 0]], [[0, 0.5], [0.75, 0.5]]],
  G: [[[1, 1], [0, 1], [0, 0], [1, 0], [1, 0.5], [0.5, 0.5]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  I: [[[0.5, 0], [0.5, 1]], [[0.2, 1], [0.8, 1]], [[0.2, 0], [0.8, 0]]],
  J: [[[1, 1], [1, 0], [0, 0], [0, 0.3]]],
  K: [[[0, 0], [0, 1]], [[1, 1], [0, 0.45]], [[0.3, 0.65], [1, 0]]],
  L: [[[0, 1], [0, 0], [1, 0]]],
  M: [[[0, 0], [0, 1], [0.5, 0.55], [1, 1], [1, 0]]],
  N: [[[0, 0], [0, 1], [1, 0], [1, 1]]],
  O: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
  P: [[[0, 0], [0, 1], [1, 1], [1, 0.5], [0, 0.5]]],
  Q: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]], [[0.6, 0.35], [1, 0]]],
  R: [[[0, 0], [0, 1], [1, 1], [1, 0.5], [0, 0.5]], [[0.4, 0.5], [1, 0]]],
  S: [[[1, 1], [0, 1], [0, 0.5], [1, 0.5], [1, 0], [0, 0]]],
  T: [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
  U: [[[0, 1], [0, 0], [1, 0], [1, 1]]],
  V: [[[0, 1], [0.5, 0], [1, 1]]],
  W: [[[0, 1], [0.2, 0], [0.5, 0.6], [0.8, 0], [1, 1]]],
  X: [[[0, 0], [1, 1]], [[0, 1], [1, 0]]],
  Y: [[[0, 1], [0.5, 0.5], [1, 1]], [[0.5, 0.5], [0.5, 0]]],
  Z: [[[0, 1], [1, 1], [0, 0], [1, 0]]],
};

/** Polylines (y-up) for `text` (digits and capital letters) centred on (cx, cy), `size` mm tall. */
export function strokeText(text, cx, cy, size) {
  const cw = size * 0.5, gap = size * 0.28;
  const total = text.length * cw + (text.length - 1) * gap;
  let x = cx - total / 2;
  const y = cy - size / 2;
  const out = [];
  const at = ([u, v]) => [x + u * cw, y + v * size];
  for (const ch of text) {
    for (const s of DIGITS[ch] || '') out.push(SEG[s].map(at));
    for (const line of LETTERS[ch] || []) out.push(line.map(at));
    x += cw + gap;
  }
  return out;
}
