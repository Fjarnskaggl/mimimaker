// Lightweight orthographic 3D preview rendered as SVG.
//
// Faces are drawn back to front. The room shell, wall/floor overlays and
// lights are drawn in fixed layers; furniture faces are ordered by an
// occlusion sort: for every pair whose screen outlines overlap, plane-side
// tests decide which one is behind, and a topological sort turns those
// pairwise answers into a drawing order (falling back to distance only to
// break cycles). This is the classic Newell approach and stays correct for
// interlocking panels where sorting by centre distance gets it wrong.
// Furniture boards are drawn with their thickness and sorted board by board
// with the same plane tests (boardSort, below); occlusionSort is the flat-face
// version, kept as the reference its tests hold the plane tests to.

import { stickerImageRects } from './export/stickers.js';
import { STICKER_INSET } from './pieces/custom.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

// Work done ordering faces (pairs looked at, segment tests, point-in-polygon
// edge visits, heap steps), so tests can hold it to a budget without timing.
export const sceneWork = { steps: 0 };
let steps = 0;

// a point or segment further than this outside a box can't touch what's in it
const SLACK = 1e-6;
const outside = (x, y, bb) => x < bb[0] - SLACK || x > bb[2] + SLACK || y < bb[1] - SLACK || y > bb[3] + SLACK;

function pointInPoly([x, y], poly) {
  let inside = false;
  steps += poly.length;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** pointInPoly, skipping the edge walk when the point is clear of the outline's box (it can't be inside). */
const inBox = (p, poly, bb) => !outside(p[0], p[1], bb) && pointInPoly(p, poly);
function segmentsCross(a, b, c, d) {
  steps++;
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  const e = 1e-9;
  return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
}
const centroid = (P) => P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length], [0, 0]);
/**
 * Do two faces' screen outlines overlap (more than just touching)? Edges of A
 * that lie clear of B's box can't cross B, and points clear of a box can't be
 * inside it, so those tests are skipped: the answer is the same.
 */
function outlinesOverlap(FA, FB) {
  const A = FA.outline, B = FB.outline, bA = FA.bb, bB = FB.bb;
  for (let i = 0; i < A.length; i++) {
    const a = A[i], b = A[(i + 1) % A.length];
    const x0 = Math.min(a[0], b[0]) - SLACK, x1 = Math.max(a[0], b[0]) + SLACK;
    const y0 = Math.min(a[1], b[1]) - SLACK, y1 = Math.max(a[1], b[1]) + SLACK;
    if (x1 < bB[0] || x0 > bB[2] || y1 < bB[1] || y0 > bB[3]) continue;
    for (let j = 0; j < B.length; j++) {
      const c = B[j], d = B[(j + 1) % B.length];
      if ((c[0] < x0 && d[0] < x0) || (c[0] > x1 && d[0] > x1) || (c[1] < y0 && d[1] < y0) || (c[1] > y1 && d[1] > y1)) continue; // the edges' boxes are apart
      if (segmentsCross(a, b, c, d)) return true;
    }
  }
  if (!FA.centre) FA.centre = centroid(A);
  if (!FB.centre) FB.centre = centroid(B);
  return inBox(FA.centre, B, bB) || inBox(FB.centre, A, bA) || A.some((p) => inBox(p, B, bB)) || B.some((p) => inBox(p, A, bA));
}

/**
 * Is face A behind face B as seen from direction `cam` (pointing at the camera)?
 * 1 = A behind B, -1 = A in front of B, 0 = can't tell (coplanar or crossing).
 */
function compareDepth(A, B, cam) {
  const classify = (pts, F) => {
    const s = Math.sign(dot(F.n, cam));
    if (!s) return 'edge';
    let above = 0, below = 0;
    for (const p of pts) {
      const d = (dot(F.n, p) - F.d) * s;
      if (d > 1e-3) above++;
      else if (d < -1e-3) below++;
    }
    if (!above && !below) return 'coplanar';
    if (!above) return 'behind';
    if (!below) return 'front';
    return 'mixed';
  };
  const ab = classify(A.pts, B);
  if (ab === 'behind') return 1;
  if (ab === 'front') return -1;
  const ba = classify(B.pts, A);
  if (ba === 'front') return 1;
  if (ba === 'behind') return -1;
  return 0;
}

/** A binary heap of face indices, farthest first, then the lower index (as a first-found scan picks). */
function faceHeap(items) {
  const h = [];
  const before = (a, b) => items[a].depth > items[b].depth || (items[a].depth === items[b].depth && a < b);
  const swap = (i, j) => { const t = h[i]; h[i] = h[j]; h[j] = t; };
  return {
    get size() { return h.length; },
    push(v) {
      h.push(v);
      for (let i = h.length - 1; i > 0;) {
        steps++;
        const p = (i - 1) >> 1;
        if (!before(h[i], h[p])) break;
        swap(i, p); i = p;
      }
    },
    pop() {
      const top = h[0], last = h.pop();
      if (h.length) {
        h[0] = last;
        for (let i = 0; ;) {
          steps++;
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < h.length && before(h[l], h[m])) m = l;
          if (r < h.length && before(h[r], h[m])) m = r;
          if (m === i) break;
          swap(i, m); i = m;
        }
      }
      return top;
    },
  };
}

/**
 * Order faces back to front using pairwise occlusion, depth as tie-break.
 *
 * Only faces whose screen boxes overlap can occlude each other, so a sweep
 * along x pairs just those. Each pair's depth test (a few dot products) runs
 * before the outline overlap test, which only matters when the depth test has
 * an answer. The drawing order is a topological sort that always draws the
 * farthest face with nothing left behind it (the first such one on a tie),
 * falling back to the farthest face left when a cycle blocks every one: the
 * same order as scanning every face for each pick, kept in heaps instead.
 */
export function occlusionSort(items, cam) {
  steps = 0;
  const n = items.length;
  const after = items.map(() => []);
  const indeg = new Array(n).fill(0);
  const byX = items.map((_, i) => i).sort((a, b) => items[a].bb[0] - items[b].bb[0] || a - b);
  for (let s = 0; s < n; s++) {
    const left = items[byX[s]];
    for (let t = s + 1; t < n; t++) {
      steps++;
      if (items[byX[t]].bb[0] >= left.bb[2]) break; // this one and every later one start right of the box
      const i = Math.min(byX[s], byX[t]), j = Math.max(byX[s], byX[t]);
      const A = items[i], B = items[j];
      if (A.bb[2] <= B.bb[0] || B.bb[2] <= A.bb[0] || A.bb[3] <= B.bb[1] || B.bb[3] <= A.bb[1]) continue;
      const r = compareDepth(A, B, cam);
      if (!r || !outlinesOverlap(A, B)) continue;
      if (r === 1) { after[i].push(j); indeg[j]++; } else { after[j].push(i); indeg[i]++; }
    }
  }
  const done = new Array(n).fill(false);
  const ready = faceHeap(items); // faces with nothing left behind them
  const all = faceHeap(items); // every face, for breaking cycles
  for (let i = 0; i < n; i++) { all.push(i); if (indeg[i] === 0) ready.push(i); }
  const order = [];
  while (order.length < n) {
    let pick = -1;
    while (pick < 0 && ready.size) { const i = ready.pop(); if (!done[i]) pick = i; }
    while (pick < 0) { const i = all.pop(); if (!done[i]) pick = i; } // cycle: draw the farthest remaining face
    done[pick] = true;
    order.push(items[pick]);
    for (const j of after[pick]) if (--indeg[j] === 0) ready.push(j);
  }
  sceneWork.steps += steps;
  return order;
}

// Night: surfaces drop to moonlight (dim, slightly blue); lights get halos.
const NIGHT_TINT = [0.34, 0.37, 0.48];
const HALOS = [[4.5, 0.1], [2.6, 0.16]];

function shade(hex, k, tint = [1, 1, 1]) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c, i) => Math.round(Math.min(255, c * k * tint[i])));
  return `rgb(${ch.join(',')})`;
}

/**
 * The sketch view's camera for a yaw/pitch (degrees): screen right and up as
 * world vectors. A world point p lands at viewBox [p·right, -p·up].
 */
export function viewBasis(yaw = -32, pitch = 26) {
  const ya = (yaw * Math.PI) / 180, pa = (pitch * Math.PI) / 180;
  const cam = [Math.sin(ya) * Math.cos(pa), -Math.cos(ya) * Math.cos(pa), Math.sin(pa)];
  const fwd = cam.map((v) => -v);
  const right = normalize(cross(fwd, [0, 0, 1]));
  return { cam, fwd, right, up: cross(right, fwd) };
}

// ------------------------------------------------------------ boards
// A piece's solid faces carry the thickness of the board they're cut from,
// which lies behind them (along -n), as in the Realistic 3D view. The sketch
// draws each as the board it is: the face of it the camera sees (front, or
// back), and the strips of its cut edges that face the camera, a shade
// darker. The rest of a board faces away and is hidden by these.
//
// Layers of a laminated block are cut to one outline and stacked along their
// normal, so they're drawn as one block: one strip per edge through the whole
// stack, and only the outside face (inner ones show only through holes). An
// edge strip pressed against another board of the piece (a finger joint's tab
// sides, the bottom of a notch, a shelf's edge in its slot) is hidden by that
// board, so it isn't drawn: what's left is what can be seen.

/** Surfaces on a piece (a cloth on a table, a poster on the wall): flat, sorted with the furniture. */
const onPiece = (f) => f.layer >= 1 && f.layer < 2 && f.item != null && !f.glow;
// how far a surface sits in front of what it lies on, for sorting only (mm)
const SURFACE_LIFT = 0.05;
const EDGE_SHADE = 0.82;
// how far outside a strip to look for a board pressed against it (mm), and the
// tolerance of that look: the gap must be well under the probe
const PROBE = 0.05, TOUCH = 1e-3;
// neighbouring edge strips meeting at more than this angle (cos 25°) have a crease line between them
const CREASE = Math.cos((25 * Math.PI) / 180);

/** Furniture faces drawn with their thickness: see-through and glowing faces stay flat. */
const isBoard = (f) => f.layer >= 2 && f.thickness > 0 && !f.glow && (f.opacity ?? 1) >= 1;

/** Twice the signed area of a 3D ring, measured around n (positive: counter-clockwise). */
function ringTurn(ring, n) {
  let x = 0, y = 0, z = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return x * n[0] + y * n[1] + z * n[2];
}

const ringKey = (ring) => ring.map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)},${p[2].toFixed(3)}`).join(';');
const shift = (p, n, k) => [p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k];

/** A board's slab, for finding what touches it: its plane, in-plane outline and 3D box. */
function slab(face) {
  const n = face.n, t = face.thickness;
  const U = normalize(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), V = cross(n, U);
  const rings = face.polys.map((r) => r.map((p) => [dot(p, U), dot(p, V)]));
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of face.polys[0]) for (const q of [p, shift(p, n, -t)]) for (let i = 0; i < 3; i++) { box[i] = Math.min(box[i], q[i]); box[i + 3] = Math.max(box[i + 3], q[i]); }
  return { face, n, t, d: dot(n, face.polys[0][0]), U, V, rings, box, bb2: rings.map((r) => r.reduce((b, [u, v]) => [Math.min(b[0], u), Math.min(b[1], v), Math.max(b[2], u), Math.max(b[3], v)], [Infinity, Infinity, -Infinity, -Infinity])) };
}

/** Is point q inside (or on the skin of) a board's slab? */
function inSlab(q, S) {
  const b = S.box;
  if (q[0] < b[0] - TOUCH || q[1] < b[1] - TOUCH || q[2] < b[2] - TOUCH || q[0] > b[3] + TOUCH || q[1] > b[4] + TOUCH || q[2] > b[5] + TOUCH) return false;
  const h = dot(S.n, q) - S.d;
  if (h > TOUCH || h < -S.t - TOUCH) return false;
  const uv = [dot(q, S.U), dot(q, S.V)];
  if (!inBox(uv, S.rings[0], S.bb2[0])) return false;
  for (let i = 1; i < S.rings.length; i++) if (inBox(uv, S.rings[i], S.bb2[i])) return false;
  return true;
}

/**
 * The furniture's boards as units to sort, each a laminated stack or a
 * single board: its polygons in drawing groups (inner faces seen through
 * holes, then edge strips, then the outside face), the slab's corners, and
 * its screen outline (the convex hull of its front and back).
 */
function boardUnits(boards, cam, light, item, proj) {
  const units = [];
  const byItem = new Map();
  for (const f of boards) {
    const S = slab(f);
    if (!byItem.has(f.item)) byItem.set(f.item, []);
    byItem.get(f.item).push(S);
  }
  for (const slabs of byItem.values()) {
    // stack the layers: a board whose back outline is the next one's front
    const fronts = new Map();
    for (const S of slabs) fronts.set(ringKey(S.face.polys[0]), S);
    for (const S of slabs) {
      const N = fronts.get(ringKey(S.face.polys[0].map((p) => shift(p, S.n, -S.t))));
      if (N && N !== S && !N.prev && dot(N.n, S.n) > 1 - 1e-9) { S.next = N; N.prev = S; }
    }
    for (const head of slabs) {
      if (head.prev) continue;
      const stack = [];
      for (let S = head; S; S = S.next) stack.push(S);
      units.push(stackUnit(stack, slabs, cam, light, item, proj));
    }
  }
  return units;
}

function stackUnit(stack, slabs, cam, light, item, proj) {
  const n = stack[0].n, T = stack.reduce((s, S) => s + S.t, 0);
  const mine = new Set(stack);
  const strips = [];
  /** Strips of a ring from `ring` back `depth` along -n, those facing the camera and not pressed against a board. */
  const edges = (ring, depth, hole) => {
    const s = Math.sign(ringTurn(ring, n)) * (hole ? -1 : 1); // outward: away from the inside, into a hole
    if (!s) return;
    const E = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const len = Math.hypot(e[0], e[1], e[2]);
      if (len < 1e-9) continue;
      const o = cross(e, n).map((v) => (v * s) / len);
      // faces away (the board itself hides it), or pressed against another board
      const shown = dot(o, cam) > 1e-6 && ![0.1, 0.5, 0.9].every((u) => {
        const q = shift(shift([a[0] + e[0] * u, a[1] + e[1] * u, a[2] + e[2] * u], n, -depth / 2), o, PROBE);
        return slabs.some((S) => !mine.has(S) && inSlab(q, S));
      });
      E.push({ a, b, o, shown });
    }
    E.forEach(({ a, b, o, shown }, i) => {
      if (!shown) return;
      const strip = item(stack[0].face, [a, b, shift(b, n, -depth), shift(a, n, -depth)], o, (0.72 + 0.38 * Math.abs(dot(o, light))) * EDGE_SHADE);
      // a strip's ends are outlined only at a corner or where the next strip
      // isn't drawn: a curved edge reads as one smooth band, not ribs
      const crease = (F) => !F.shown || dot(F.o, o) < CREASE;
      strip.ends = [crease(E[(i + E.length - 1) % E.length]), crease(E[(i + 1) % E.length])];
      strip.part = 'edge'; // not the face itself: carries none of its marks (score lines)
      strips.push(strip);
    });
  };
  edges(stack[0].face.polys[0], T, false);
  for (const S of stack) S.face.polys.slice(1).forEach((r) => edges(r, S.t, true));
  // faces the camera sees, nearest last: an inner one only where a nearer layer has holes
  const facing = dot(n, cam);
  const lit = 0.72 + 0.38 * Math.abs(dot(n, light));
  const caps = [];
  if (Math.abs(facing) > 1e-6) {
    const seen = facing > 0 ? stack : [...stack].reverse(); // nearest first
    const nc = facing > 0 ? n : n.map((v) => -v);
    seen.forEach((S, k) => {
      if (k > 0 && !seen.slice(0, k).some((F) => F.face.polys.length > 1)) return;
      const rings = facing > 0 ? S.face.polys : S.face.polys.map((r) => r.map((p) => shift(p, n, -S.t)));
      const cap = item(S.face, rings[0], nc, lit, rings);
      if (k > 0) cap.part = 'inner'; // a layer's face inside the block, seen only through holes
      caps.unshift(cap);
    });
  }
  const outer = caps.length ? caps.pop() : null;
  const groups = [...caps.map((c) => [c]), strips, ...(outer ? [[outer]] : [])].filter((g) => g.length);
  // the block's corners: its outline's convex hull, front and back (which side
  // of a plane a block lies on only ever depends on these)
  const ring = stack[0].face.polys[0];
  const front = hull(stack[0].rings[0].map(([u, v], i) => [u, v, i])).map((h) => ring[h[2]]);
  const back = front.map((p) => shift(p, n, -T));
  const pts = front.concat(back);
  let nc = null, dc = 0;
  if (facing > 1e-6) { nc = n; dc = dot(n, front[0]); } else if (facing < -1e-6) { nc = n.map((v) => -v); dc = dot(nc, back[0]); }
  return unit(groups, pts, hull(pts.map(proj)), nc, dc, T, stack[0].face.item);
}

/** A flat face as a unit of its own. */
function flatUnit(it, cam) {
  const s = Math.sign(dot(it.n, cam));
  return unit([[it]], it.pts, it.outline, s ? it.n.map((v) => v * s) : null, it.d * s, 0, it.face.item);
}

function unit(groups, pts, outline, nc, dc, t, item) {
  const bb = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of outline) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
  const polys = groups.flat();
  let near = Infinity, far = -Infinity;
  for (const p of polys) { near = Math.min(near, p.depth); far = Math.max(far, p.depth); }
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let i = 0; i < 3; i++) { if (p[i] < box[i]) box[i] = p[i]; if (p[i] > box[i + 3]) box[i + 3] = p[i]; }
  // every corner of the box is a corner of the unit: a square-on board
  const square = pts.length === 8 && pts.every((p) => [0, 1, 2].every((i) => Math.abs(p[i] - box[i]) < 1e-9 || Math.abs(p[i] - box[i + 3]) < 1e-9));
  return { groups, polys, pts, outline, bb, box, square, nc, dc, t, near, far, item };
}

/** Convex hull of 2D points (monotone chain). */
function hull(P) {
  const pts = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

/**
 * Where a unit's corners lie against the plane nc·p = d: 1 all in front (or
 * on it), -1 all behind (or on), 0 neither. Its 3D box answers first when it
 * lies wholly to one side (exact for the usual square-on boards).
 */
function side(U, nc, d) {
  const lo = U.box, hi = U.box;
  let min = -d, max = -d;
  for (let i = 0; i < 3; i++) {
    const a = nc[i] * lo[i], b = nc[i] * hi[i + 3];
    if (a < b) { min += a; max += b; } else { min += b; max += a; }
  }
  steps++;
  if (min > 1e-3) return 1;
  if (max < -1e-3) return -1;
  if (min < -1e-3 && max > 1e-3 && U.square) return 0; // a square-on box's corners are its own
  let front = 0, back = 0;
  steps += U.pts.length;
  for (const p of U.pts) {
    const v = nc[0] * p[0] + nc[1] * p[1] + nc[2] * p[2] - d;
    if (v > 1e-3) { if (back) return 0; front++; } else if (v < -1e-3) { if (front) return 0; back++; }
  }
  return front ? 1 : back ? -1 : 0;
}

/**
 * Is solid A behind solid B (1), in front of it (-1), or can no one plane
 * tell (0)? A board lies between the plane of the face the camera sees and
 * that plane t further back: what is wholly behind B's back plane, or wholly
 * in front of A's front plane, can't hide B or be hidden by A.
 */
function compareSolids(A, B) {
  if (B.nc && side(A, B.nc, B.dc - B.t) === -1) return 1;
  if (A.nc && side(B, A.nc, A.dc) === 1) return 1;
  if (A.nc && side(B, A.nc, A.dc - A.t) === -1) return -1;
  if (B.nc && side(A, B.nc, B.dc) === 1) return -1;
  return 0;
}

/**
 * Order the furniture back to front, board by board. Each unit (a board, a
 * laminated block, a flat face) is drawn group by group: faces seen through
 * holes, its edge strips, then the face the camera sees, which nothing of the
 * same unit can cover. Units whose outlines overlap are ordered by the planes
 * of their slabs when one separates them. Boards of one piece that touch or
 * interlock (a tab in its notch) are ordered polygon by polygon with the
 * plane tests occlusionSort uses; pieces standing in each other are ordered by
 * their main faces, as flat faces were. The drawing order is a topological
 * sort, farthest first, as in occlusionSort.
 */
export function boardSort(units, cam) {
  steps = 0;
  const items = [];
  for (const U of units) { U.first = items.length; for (const p of U.polys) items.push(p); }
  const P = items.length, m = units.length;
  // nodes: every polygon, then each unit's gates (start, between groups, end), which draw nothing
  const nodes = items.map((it) => ({ depth: it.depth }));
  const after = [], indeg = [];
  const node = (depth) => { nodes.push({ depth }); return nodes.length - 1; };
  const edge = (a, b) => { (after[a] ||= []).push(b); indeg[b] = (indeg[b] || 0) + 1; };
  for (const U of units) {
    let gate = U.start = node(U.far), k = U.first;
    for (const g of U.groups) {
      const next = node(U.near);
      for (let i = 0; i < g.length; i++, k++) { edge(gate, k); edge(k, next); }
      gate = next;
    }
    U.end = gate;
  }
  const box = (a, b) => a.bb[2] <= b.bb[0] || b.bb[2] <= a.bb[0] || a.bb[3] <= b.bb[1] || b.bb[3] <= a.bb[1];
  /** fn(a, b, q) for each polygon a of A and b of B whose outlines overlap; with `depthFirst`, only where compareDepth (q) can tell, asked first as it's cheaper. */
  const overlapping = (A, B, fn, depthFirst = false) => {
    const nearB = [];
    for (let b = B.first; b < B.first + B.polys.length; b++) { steps++; if (!box(items[b], A)) nearB.push(b); }
    if (!nearB.length) return;
    for (let a = A.first; a < A.first + A.polys.length; a++) {
      steps++;
      const pa = items[a];
      if (box(pa, B)) continue;
      for (const b of nearB) {
        steps++;
        const pb = items[b];
        if (box(pa, pb)) continue;
        const q = depthFirst ? compareDepth(pa, pb, cam) : 0;
        if (depthFirst && !q) continue;
        if (outlinesOverlap(pa, pb)) fn(a, b, q);
      }
    }
  };
  const byX = units.map((_, i) => i).sort((a, b) => units[a].bb[0] - units[b].bb[0] || a - b);
  for (let s = 0; s < m; s++) {
    const left = units[byX[s]];
    for (let t = s + 1; t < m; t++) {
      steps++;
      if (units[byX[t]].bb[0] >= left.bb[2]) break;
      const A = units[Math.min(byX[s], byX[t])], B = units[Math.max(byX[s], byX[t])];
      if (box(A, B)) continue;
      let r = compareSolids(A, B);
      if (!r && A.item !== B.item && A.nc && B.nc) r = compareDepth(A.polys[A.polys.length - 1], B.polys[B.polys.length - 1], cam);
      if (r) {
        if (!outlinesOverlap(A, B)) continue;
        const [far, near] = r === 1 ? [A, B] : [B, A];
        if (A.item === B.item) {
          // within a piece, each polygon of the one behind goes before those of
          // the other it overlaps: only those, as tying it to the rest of a
          // piece's tightly packed boards can make loops
          overlapping(far, near, (a, b) => edge(a, b));
        } else {
          // between pieces, what of the one behind reaches the other goes first
          const from = [], to = [];
          for (let k = far.first; k < far.first + far.polys.length; k++) { steps++; if (!box(items[k], near)) from.push(k); }
          for (let k = near.first; k < near.first + near.polys.length; k++) { steps++; if (!box(items[k], far)) to.push(k); }
          if (from.length * to.length <= from.length + to.length + 4) { for (const a of from) for (const b of to) edge(a, b); } else {
            const via = node(far.far); // many to many: through a node of their own
            for (const a of from) edge(a, via);
            for (const b of to) edge(via, b);
          }
        }
        continue;
      }
      if (A.item !== B.item) continue;
      // boards of one piece that touch or interlock: polygon by polygon
      overlapping(A, B, (a, b, q) => (q === 1 ? edge(a, b) : edge(b, a)), true);
    }
  }
  const done = new Array(nodes.length).fill(false);
  const ready = faceHeap(nodes); // nodes with nothing left before them
  const all = faceHeap(nodes); // every polygon, for breaking loops (each loop has one)
  for (let i = 0; i < nodes.length; i++) { if (i < P) all.push(i); if (!indeg[i]) ready.push(i); }
  const order = [];
  while (order.length < P) {
    let pick = -1;
    while (pick < 0 && ready.size) { const i = ready.pop(); if (!done[i]) pick = i; }
    while (pick < 0) { const i = all.pop(); if (!done[i]) pick = i; } // a loop: the farthest polygon left
    done[pick] = true;
    if (pick < P) order.push(items[pick]);
    for (const j of after[pick] || []) if (--indeg[j] === 0) ready.push(j);
  }
  sceneWork.steps += steps;
  return order;
}

/**
 * An edge strip [a, b, b', a'] is outlined along the board's edges (a–b and
 * b'–a'); its ends (b–b', a'–a) only where `ends` says there's a crease. As a
 * dash pattern over the outline: the dashes are the sides drawn.
 */
function stripDash(q, [start, end]) {
  if (start && end) return '';
  const len = (i) => Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1]);
  const [ab, bb, ba, aa] = [0, 1, 2, 3].map(len);
  const runs = end ? [ab + bb + ba, aa] : start ? [ab, bb, ba + aa] : [ab, bb, ba, aa];
  return ` stroke-dasharray="${runs.map((v) => v.toFixed(2)).join(' ')}"`;
}

/**
 * A drawn face's score lines as one thin dark path: those on its front when
 * the front faces the camera, on the back of its board when the back does.
 * Ghosted walls, halos and glows get none, nor a board's edge strips and the
 * inner faces of a laminated block (d.part): only the face itself has them.
 */
function scorePath(d, { cam, proj, sw }) {
  const face = d.face;
  if ((!face.scores && !face.backScores) || d.part || d.ghost || face.halo || face.glow || !(d.opacity > 0)) return '';
  const facing = dot(face.n, cam);
  const lines = facing > 1e-6 ? face.scores : facing < -1e-6 ? face.backScores : null;
  if (!lines?.length) return '';
  const dStr = lines.map((line) => 'M' + line.map((p) => proj(p).map((v) => v.toFixed(2)).join(' ')).join('L')).join('');
  return `<path class="scores" pointer-events="none" d="${dStr}" fill="none" stroke="rgb(52,38,26)" stroke-opacity="${+(0.7 * Math.min(1, d.opacity)).toFixed(2)}" stroke-width="${sw(0.3)}" stroke-linecap="round"/>`;
}

/**
 * @param {Array} faces  {layer, polys: [[x,y,z]…][], n, color, opacity, cull, thickness,
 *                       scores?, backScores? (3D polylines on its front / back)}
 * @param {object} view  {yaw, pitch} in degrees; night; selected = item index to outline;
 *                       selectedLed = LED index to ring; zoom
 */
// ---------------------------------------------------------------- stickers
// A custom piece's stickers (compiled.stickers) drawn on its faces. Each
// sticker gets a frame on its faces in 3D: one plane for a flat face, or the
// faces unrolled one after another round a curved side. The view is
// orthographic, so a face's frame maps to the screen by an affine transform:
// the picture is drawn once in sticker space and placed on each face by a
// matrix, clipped to the face's outline.
let stickerRenders = 0;
const UP = [0, 0, 1];

/** Sticker frames by face: Map(face → [{ u, v, n, off, w, h }]): u, v the picture's axes on the face, n its normal, off where its top left is along u and v. */
function stickerFrames(faces, byId) {
  const groups = new Map();
  for (const f of faces) {
    for (const [key, side] of [['sticker', 1], ['backSticker', -1]]) {
      const id = f[key];
      if (!id || !byId.has(id)) continue;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push({ f, n: f.n.map((x) => x * side) });
    }
  }
  const frames = new Map();
  for (const [id, list] of groups) {
    const n0 = list[0].n;
    const flat = list.every((e) => dot(e.n, n0) > 0.999);
    const vertical = Math.abs(n0[2]) < 0.9;
    const axisV = (n) => (Math.abs(n[2]) < 0.9 ? normalize(UP.map((x, i) => x - n[i] * n[2])) : n[2] > 0 ? [0, 1, 0] : [0, -1, 0]);
    const span = (pts, a) => pts.reduce((r, p) => { const k = dot(p, a); return [Math.min(r[0], k), Math.max(r[1], k)]; }, [Infinity, -Infinity]);
    if (flat || !vertical) {
      const v = axisV(n0), u = cross(v, n0);
      const pts = list.flatMap((e) => e.f.polys[0]);
      const [u0, u1] = span(pts, u), [v0, v1] = span(pts, v);
      // a standing flat's face runs on down its tab: its sticker starts at the top and is its own height
      const sh = vertical ? byId.get(id).h + 2 * STICKER_INSET : 0;
      const fr = { id, u, v, off: [u0, v1], w: u1 - u0, h: sh > 0 && sh < v1 - v0 - 0.01 ? sh : v1 - v0 };
      for (const e of list) frames.set(e.f, [...(frames.get(e.f) || []), { ...fr, n: e.n }]);
      continue;
    }
    // a curved side: the faces round it in turn, from a seam at the back
    const v = [0, 0, 1];
    const [v0, v1] = span(list.flatMap((e) => e.f.polys[0]), v);
    const angle = (n) => (Math.atan2(n[1], n[0]) + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI);
    const ring = list.map((e) => { const u = cross(v, e.n); const [a, b] = span(e.f.polys[0], u); return { ...e, u, a, len: b - a, ang: angle(e.n) }; }).sort((p, q) => p.ang - q.ang);
    let at = 0;
    const total = ring.reduce((t, e) => t + e.len, 0);
    for (const e of ring) {
      frames.set(e.f, [...(frames.get(e.f) || []), { id, u: e.u, v, off: [e.a - at, v1], w: total, h: v1 - v0, from: at, to: at + e.len, n: e.n }]);
      at += e.len;
    }
  }
  return frames;
}

/**
 * The frame of a side sticker on one edge strip of a stacked round piece
 * (its layers' edges are its side): the strip runs a → b round the outline,
 * and the picture is unrolled round it from a seam at the back.
 */
function edgeFrame(d, byId, rings) {
  const id = d.face.sideSticker;
  if (!id || !byId.has(id)) return null;
  const ring = d.face.polys[0];
  let R = rings.get(ring);
  if (!R) {
    const c = ring.reduce((m, p) => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length], [0, 0]);
    const back = (p) => Math.abs(Math.atan2(p[0] - c[0], -(p[1] - c[1]))); // 0 straight behind
    let seam = 0;
    ring.forEach((p, k) => { if (back(p) < back(ring[seam])) seam = k; });
    const at = new Array(ring.length);
    let len = 0;
    for (let j = 0; j < ring.length; j++) {
      const k = (seam + j) % ring.length, q = ring[(k + 1) % ring.length];
      at[k] = len;
      len += Math.hypot(q[0] - ring[k][0], q[1] - ring[k][1], q[2] - ring[k][2]);
    }
    R = { at, len };
    rings.set(ring, R);
  }
  const a = d.pts[0], b = d.pts[1], k = ring.indexOf(a);
  if (k < 0) return null;
  const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], el = Math.hypot(...e);
  if (el < 1e-9) return null;
  const v = normalize(d.face.n), o = d.n;
  const dir = e.map((x) => x / el), right = dot(dir, cross(v, o)) > 0;
  const u = right ? dir : dir.map((x) => -x);
  const xa = right ? R.at[k] : R.len - R.at[k]; // where a is along the unrolled side
  const vs = d.pts.map((p) => dot(p, v)), v1 = Math.max(...vs), v0 = Math.min(...vs);
  // P(x, y) = a + u (x - xa) + v (v1 - y - (a·v)): the offset is along u and v from the origin
  const off = [dot(a, u) - xa, v1];
  return [{ id, u, v, off, w: R.len, h: v1 - v0, from: right ? xa : xa - el, to: right ? xa + el : xa, n: o }];
}

/**
 * Every sticker's surfaces in 3D, for the Realistic 3D view: { id, item, fr,
 * n, rings } — the face (or the strip of a stacked round piece's side) it
 * covers, on the side the sticker is on, with the frame that maps its points
 * to the sticker (x = p·u − off[0], y = off[1] − p·v, mm from its top left).
 */
export function stickerSurfaces(faces, stickers, images) {
  const byId = new Map((stickers || []).filter((s) => images?.[s.image]).map((s) => [s.id, s]));
  if (!byId.size) return [];
  const out = [];
  for (const [face, list] of stickerFrames(faces, byId)) {
    for (const fr of list) {
      const t = dot(fr.n, face.n) < 0 ? face.thickness || 0 : 0; // a board's back is a thickness behind its front
      out.push({ id: fr.id, item: face.item, fr, n: fr.n, rings: face.polys.map((r) => r.map((p) => shift(p, face.n, -t))) });
    }
  }
  // a stacked round piece's side: strips round its top layer's outline, down the whole stack
  const sides = new Map();
  for (const f of faces) if (f.sideSticker && byId.has(f.sideSticker)) { if (!sides.has(f.sideSticker)) sides.set(f.sideSticker, []); sides.get(f.sideSticker).push(f); }
  const rings = new Map();
  for (const list of sides.values()) {
    const v = normalize(list[0].n);
    const level = (f) => dot(v, f.polys[0][0]);
    const top = list.reduce((a, b) => (level(b) > level(a) ? b : a));
    const depth = level(top) - Math.min(...list.map((f) => level(f) - (f.thickness || 0)));
    const ring = top.polys[0], s = Math.sign(ringTurn(ring, v));
    if (!s || !(depth > 0)) continue;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...e);
      if (len < 1e-9) continue;
      const o = cross(e, v).map((x) => (x * s) / len);
      const pts = [a, b, shift(b, v, -depth), shift(a, v, -depth)];
      const [fr] = edgeFrame({ face: top, pts, n: o }, byId, rings) || [];
      if (fr) out.push({ id: fr.id, item: top.item, fr, n: o, rings: [pts] });
    }
  }
  return out;
}

/** The sticker markup for a scene: defs (pictures once, clip paths) and an overlay per drawn face. */
function stickerLayer(drawn, faces, { stickers, images, proj, cam }) {
  const byId = new Map((stickers || []).filter((s) => images?.[s.image]).map((s) => [s.id, s]));
  if (!byId.size) return null;
  const frames = stickerFrames(faces, byId);
  const rings = new Map(); // a layered round piece's outline, measured round from its seam
  if (!frames.size && !faces.some((f) => f.sideSticker && byId.has(f.sideSticker))) return null;
  const tag = `stk${++stickerRenders}`;
  const pics = new Map(), defs = [], over = new Map();
  const n2 = (v) => +v.toFixed(4);
  drawn.forEach((d, i) => {
    const list = d.part === 'edge' ? edgeFrame(d, byId, rings) : frames.get(d.face);
    if (!list || (d.part && d.part !== 'edge') || d.ghost || d.face.halo) return; // an inner layer carries none
    for (const fr of list) {
      if (dot(fr.n, d.n) < 0.999 || dot(fr.n, cam) <= 1e-6) continue; // the other side of the face, or turned away
      const s = byId.get(fr.id), im = images[s.image];
      if (!pics.has(s.image)) { pics.set(s.image, `${tag}p${pics.size}`); defs.push(`<image id="${pics.get(s.image)}" href="${im.src}" width="1" height="1" preserveAspectRatio="none"/>`); }
      const clip = `${tag}c${i}`;
      defs.push(`<clipPath id="${clip}"><path d="${d.poly2.map((poly) => 'M' + poly.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L') + 'Z').join('')}" clip-rule="evenodd"/></clipPath>`);
      // sticker space (mm, y down from its top left) → screen
      const pu = proj(fr.u), pv = proj(fr.v), o = proj(fr.u.map((x, k) => x * fr.off[0] + fr.v[k] * fr.off[1] + fr.n[k] * d.d)); // d.d: the drawn face's plane (a board's back is a thickness behind its front)
      const m = [pu[0], pu[1], -pv[0], -pv[1], o[0], o[1]].map(n2).join(' ');
      const rects = stickerImageRects({ ...s, w: fr.w, h: fr.h }, im).filter((r) => fr.from == null || (r.x < fr.to && r.x + r.w > fr.from));
      const uses = rects.map((r) => `<use class="sticker" href="#${pics.get(s.image)}" transform="matrix(${n2(r.w)} 0 0 ${n2(r.h)} ${n2(r.x)} ${n2(r.y)})"/>`).join('');
      over.set(i, (over.get(i) || '') + `<g clip-path="url(#${clip})" pointer-events="none"><g transform="matrix(${m})">${uses}</g></g>`);
    }
  });
  return over.size ? { defs: `<defs>${defs.join('')}</defs>`, over } : null;
}

export function renderScene(faces, { yaw = -32, pitch = 26, night = false, selected = null, selectedLed = null, zoom = 1, stickers = null, images = null } = {}) {
  const { cam, fwd, right, up } = viewBasis(yaw, pitch);
  const light = normalize([-0.4, -0.8, 1]);
  const proj = (p) => [dot(p, right), -dot(p, up)];

  const drawn = [];
  // one polygon of a board, ready to sort: `rings` are its outline and holes
  const item = (face, pts, n, k, rings = [pts]) => {
    const poly2 = rings.map((ring) => ring.map(proj));
    const outline = poly2[0];
    const bb = [Infinity, Infinity, -Infinity, -Infinity];
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
    for (const [x, y] of outline) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
    return {
      face, depth: (cx * fwd[0] + cy * fwd[1] + cz * fwd[2]) / pts.length, opacity: face.opacity, ghost: false,
      fill: shade(face.color, k, night ? NIGHT_TINT : undefined), poly2, outline, bb, pts, n, d: dot(n, pts[0]),
    };
  };
  const boards = []; // the furniture's solid faces, drawn as boards
  for (const face of faces) {
    if (isBoard(face)) { boards.push(face); continue; }
    const facing = dot(face.n, cam);
    let opacity = face.opacity;
    let ghost = false;
    if (face.layer < 2 && !face.glow && facing < -1e-6) { ghost = true; opacity = face.layer === 0 ? 0.12 : 0.06; }
    if (face.cull && facing <= 1e-6) continue;
    const c = face.polys[0].reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / face.polys[0].length);
    const k = 0.72 + 0.38 * Math.abs(dot(face.n, light));
    const poly2 = face.polys.map((poly) => poly.map(proj));
    const outline = poly2[0];
    const bb = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of outline) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
    // a piece's surface (a cloth on a table, a poster) is sorted with the
    // furniture, a hair in front of what it lies on so it draws on top
    const lift = onPiece(face) ? SURFACE_LIFT : 0;
    const pts = lift ? face.polys[0].map((p) => p.map((v, i) => v + face.n[i] * lift)) : face.polys[0];
    drawn.push({
      // a lamp's card shade (face.lit: its light's colour) glows at night instead of going dark
      face, depth: dot(c, fwd), opacity, ghost, fill: night && face.lit ? shade(face.lit, 0.75 + 0.25 * k) : shade(face.color, k, night ? NIGHT_TINT : undefined), poly2, outline, bb,
      pts, n: face.n, d: dot(face.n, pts[0]),
    });
    if (night && face.glow && face.opacity >= 1) {
      // concentric halos around each bulb, drawn under it
      for (const [scale, op] of HALOS) {
        const c2 = outline.reduce((sum, p) => [sum[0] + p[0] / outline.length, sum[1] + p[1] / outline.length], [0, 0]);
        drawn.push({ face: { ...face, halo: true }, opacity: op, poly2: [outline.map(([x, y]) => [c2[0] + (x - c2[0]) * scale, c2[1] + (y - c2[1]) * scale])], depth: 0 });
      }
    }
  }
  // fixed layers: room shell, overlays & decor on surfaces, furniture (occlusion
  // sorted), then ghosted walls (so they never hide anything) and lights on top
  const rank = (d) => (d.face.glow ? 4 : d.ghost ? 3 : d.face.layer >= 2 || onPiece(d.face) ? 2 : d.face.layer >= 1 ? 1 : 0);
  const byRank = [0, 1, 2, 3, 4].map((r) => drawn.filter((d) => rank(d) === r));
  byRank[1].sort((a, b) => a.face.layer - b.face.layer);
  const units = boardUnits(boards, cam, light, item, proj);
  for (const d of byRank[2]) units.push(flatUnit(d, cam));
  byRank[2] = boardSort(units, cam);
  byRank[4].sort((a, b) => Number(!a.face.halo) - Number(!b.face.halo)); // halos under bulbs
  drawn.length = 0;
  for (const group of byRank) drawn.push(...group);

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of drawn) for (const poly of d.poly2) for (const [x, y] of poly) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (!drawn.length) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>';
  const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
  // zoom > 1 closes in on the centre of the fitted view, < 1 backs off
  const z = zoom > 0 ? zoom : 1;
  const w = (x1 - x0 + 2 * pad) / z, hgt = (y1 - y0 + 2 * pad) / z;
  const vb = [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - hgt / 2, w, hgt].map((v) => v.toFixed(2)).join(' ');
  const sw = (v) => +(v / z).toFixed(3); // keep line weights steady as the view zooms
  const paths = drawn.map((d) => {
    const dStr = d.poly2.map((poly) => 'M' + poly.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L') + 'Z').join('');
    if (d.face.halo) return `<path class="halo" pointer-events="none" d="${dStr}" fill="${d.face.color}" fill-opacity="${d.opacity}"/>`;
    if (d.face.glow) {
      // a light's glow carries its LED index so a click can select it; the selected one is ringed
      const led = d.face.led != null ? ` data-led="${d.face.led}"` : '';
      const ring = selectedLed != null && d.face.led === selectedLed && d.face.opacity < 1 ? ` class="sel-led" stroke-width="${sw(0.9)}"` : '';
      return `<path${led}${ring} d="${dStr}" fill="${d.face.color}" fill-opacity="${d.opacity}"/>`;
    }
    // furniture faces carry their item index so a click can select the piece
    const item = d.face.item != null ? ` data-item="${d.face.item}"` : '';
    const dash = d.ends ? stripDash(d.poly2[0], d.ends) : '';
    if (selected != null && d.face.item === selected) {
      return `<path class="sel"${item} d="${dStr}" fill="${d.fill}" fill-opacity="${d.opacity}" fill-rule="evenodd" stroke="#2340a8" stroke-width="${sw(0.7)}" stroke-linejoin="round"${dash}/>`;
    }
    // ghosted walls are drawn on top but are see-through: let clicks pass to the piece behind
    const ghost = d.ghost ? ' pointer-events="none"' : '';
    return `<path${item}${ghost} d="${dStr}" fill="${d.fill}" fill-opacity="${d.opacity}" fill-rule="evenodd" stroke="rgba(40,30,20,${d.ghost ? 0.25 : 0.55})" stroke-width="${sw(0.25)}" stroke-linejoin="round"${dash}/>`;
  });
  // score lines (drawer and door gaps, keys) go on just after their face, so
  // whatever is drawn in front of the face later covers them too
  const stk = stickers ? stickerLayer(drawn, faces, { stickers, images, proj, cam }) : null;
  drawn.forEach((d, i) => { paths[i] += (stk?.over.get(i) || '') + scorePath(d, { cam, proj, sw }); });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" class="scene-svg" style="--scene-zoom:${z}" role="img" aria-label="3D preview of the assembled kit">${stk?.defs || ''}${paths.join('')}</svg>`;
}
