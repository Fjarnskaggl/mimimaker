// Lightweight orthographic 3D preview rendered as SVG.
//
// Faces are drawn back to front. The room shell, wall/floor overlays and
// lights are drawn in fixed layers; furniture faces are ordered by an
// occlusion sort: for every pair whose screen outlines overlap, plane-side
// tests decide which one is behind, and a topological sort turns those
// pairwise answers into a drawing order (falling back to distance only to
// break cycles). This is the classic Newell approach and stays correct for
// interlocking panels where sorting by centre distance gets it wrong.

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

/**
 * A drawn face's score lines as one thin dark path: those on its front when
 * the front faces the camera, on the back of its board when the back does.
 * Ghosted walls, halos and glows get none.
 */
function scorePath(d, { cam, proj, sw }) {
  const face = d.face;
  if ((!face.scores && !face.backScores) || d.ghost || face.halo || face.glow || !(d.opacity > 0)) return '';
  const facing = dot(face.n, cam);
  const lines = facing > 1e-6 ? face.scores : facing < -1e-6 ? face.backScores : null;
  if (!lines?.length) return '';
  const dStr = lines.map((line) => 'M' + line.map((p) => proj(p).map((v) => v.toFixed(2)).join(' ')).join('L')).join('');
  return `<path class="scores" pointer-events="none" d="${dStr}" fill="none" stroke="rgb(52,38,26)" stroke-opacity="${+(0.7 * Math.min(1, d.opacity)).toFixed(2)}" stroke-width="${sw(0.3)}" stroke-linecap="round"/>`;
}

/**
 * @param {Array} faces  {layer, polys: [[x,y,z]…][], n, color, opacity, cull,
 *                       scores?, backScores? (3D polylines on its front / back)}
 * @param {object} view  {yaw, pitch} in degrees; night; selected = item index to outline;
 *                       selectedLed = LED index to ring; zoom
 */
export function renderScene(faces, { yaw = -32, pitch = 26, night = false, selected = null, selectedLed = null, zoom = 1 } = {}) {
  const { cam, fwd, right, up } = viewBasis(yaw, pitch);
  const light = normalize([-0.4, -0.8, 1]);
  const proj = (p) => [dot(p, right), -dot(p, up)];

  const drawn = [];
  for (const face of faces) {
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
    drawn.push({
      face, depth: dot(c, fwd), opacity, ghost, fill: shade(face.color, k, night ? NIGHT_TINT : undefined), poly2, outline, bb,
      pts: face.polys[0], n: face.n, d: dot(face.n, face.polys[0][0]),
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
  const rank = (d) => (d.face.glow ? 4 : d.ghost ? 3 : d.face.layer >= 2 ? 2 : d.face.layer >= 1 ? 1 : 0);
  const byRank = [0, 1, 2, 3, 4].map((r) => drawn.filter((d) => rank(d) === r));
  byRank[1].sort((a, b) => a.face.layer - b.face.layer);
  byRank[2] = occlusionSort(byRank[2], cam);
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
    if (selected != null && d.face.item === selected) {
      return `<path class="sel"${item} d="${dStr}" fill="${d.fill}" fill-opacity="${d.opacity}" fill-rule="evenodd" stroke="#2340a8" stroke-width="${sw(0.7)}" stroke-linejoin="round"/>`;
    }
    // ghosted walls are drawn on top but are see-through: let clicks pass to the piece behind
    const ghost = d.ghost ? ' pointer-events="none"' : '';
    return `<path${item}${ghost} d="${dStr}" fill="${d.fill}" fill-opacity="${d.opacity}" fill-rule="evenodd" stroke="rgba(40,30,20,${d.ghost ? 0.25 : 0.55})" stroke-width="${sw(0.25)}" stroke-linejoin="round"/>`;
  });
  // score lines (drawer and door gaps, keys) go on just after their face, so
  // whatever is drawn in front of the face later covers them too
  drawn.forEach((d, i) => { paths[i] += scorePath(d, { cam, proj, sw }); });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" class="scene-svg" style="--scene-zoom:${z}" role="img" aria-label="3D preview of the assembled kit">${paths.join('')}</svg>`;
}
