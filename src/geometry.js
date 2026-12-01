// 2D geometry helpers. Panel coordinates are in millimetres, y pointing up.

/**
 * An edge profile describes how a straight panel edge deviates from the
 * nominal rectangle. It is a list of segments {a0, a1, d} that cover the
 * edge from 0 to its length L, where d is the inward depth of the material
 * boundary along that segment (0 = on the nominal edge, t = notched in by the
 * material thickness, negative = a tab protruding outward).
 */
export function profilePlain(L) {
  return [{ a0: 0, a1: L, d: 0 }];
}

/** Odd number of finger segments of roughly `fingerWidth` along an edge. */
export function fingerCount(L, fingerWidth) {
  let n = Math.floor(L / fingerWidth);
  if (n % 2 === 0) n -= 1;
  return Math.max(1, n);
}

/**
 * Finger-joint profile. Both mating panels use the same `n`; the panel with
 * `keepEnds` keeps the even segments (including both corners), its partner
 * keeps the odd ones, so the two edges interlock exactly.
 */
export function profileFingers(L, t, n, keepEnds) {
  const seg = L / n;
  const out = [];
  for (let k = 0; k < n; k++) {
    const kept = (k % 2 === 0) === keepEnds;
    out.push({ a0: k * seg, a1: (k + 1) * seg, d: kept ? 0 : t });
  }
  return out;
}

/**
 * Where the tabs go on a jointed edge. Like store-bought miniature house kits,
 * an edge gets as few tabs as hold it square instead of a comb of fingers:
 * one in the middle of a short edge, two near the corners of a medium one (so
 * the joint can't rack), and a third in the middle of a long one (so it can't
 * bow). Tabs widen with the edge (about 12 % of it, from `fingerWidth` up to
 * three times that) and no segment is narrower than `fingerWidth`, so there
 * are no slivers for a blade to tear. An edge shorter than three finger widths
 * gets no tab at all: one panel sits in a plain notch along the other.
 *
 * Returns an odd number of segments {a0, a1, tab} covering 0…L; the tabs are
 * the odd ones. The higher-ranked panel keeps the even segments (and so both
 * corners), its partner keeps the tabs (see profileJoint).
 */
export function jointSegments(L, fingerWidth, edge = 0) {
  // `edge`: how much of each end the panel at the corner takes away (the
  // board thickness), so the strip either side of a tab stays fw wide
  const fw = fingerWidth, e = fw + edge;
  if (L < 3 * fw + 2 * edge) return [{ a0: 0, a1: L, tab: false }];
  let k = L < 60 ? 1 : L <= 160 ? 2 : 3;
  let w = Math.min(Math.max(0.12 * L, fw), 3 * fw);
  while (k > 1 && L < k * w + (k - 1) * fw + 2 * e) k--;
  const cuts = [];
  if (k === 1) {
    w = Math.min(w, L / 3, L - 2 * e);
    cuts.push((L - w) / 2);
  } else {
    // outer tabs centred ~20 % in from each corner, the rest spread between
    const end = Math.min(Math.max(e, 0.2 * L - w / 2), (L - k * w - (k - 1) * fw) / 2);
    const gap = (L - 2 * end - k * w) / (k - 1);
    for (let i = 0; i < k; i++) cuts.push(end + i * (w + gap));
  }
  const segs = [];
  let a = 0;
  for (const c of cuts) {
    segs.push({ a0: a, a1: c, tab: false }, { a0: c, a1: c + w, tab: true });
    a = c + w;
  }
  segs.push({ a0: a, a1: L, tab: false });
  return segs;
}

/** Edge profile for one side of a sparse joint; `keepEnds` = the higher-ranked panel. */
export function profileJoint(segs, t, keepEnds) {
  return segs.map(({ a0, a1, tab }) => ({ a0, a1, d: tab === keepEnds ? t : 0 }));
}

/** Narrowest segment of a jointed edge (for the blade-size warning). */
export function narrowestSegment(segs) {
  return Math.min(...segs.map((s) => s.a1 - s.a0));
}

/** `count` evenly spaced tabs protruding by `t` (used for shelves). */
export function profileTabs(L, t, count = 2) {
  const n = 2 * count + 1;
  const seg = L / n;
  const out = [];
  for (let k = 0; k < n; k++) out.push({ a0: k * seg, a1: (k + 1) * seg, d: k % 2 === 1 ? -t : 0 });
  return out;
}

/**
 * Build the closed outline of a w×h panel from four edge profiles, ordered
 * bottom, right, top, left (counter-clockwise). Corner points are resolved
 * from the depths of the two edges meeting there.
 */
export function panelOutline(w, h, edges) {
  const frames = [
    { o: [0, 0], dir: [1, 0], n: [0, 1], L: w },
    { o: [w, 0], dir: [0, 1], n: [-1, 0], L: h },
    { o: [w, h], dir: [-1, 0], n: [0, -1], L: w },
    { o: [0, h], dir: [0, -1], n: [1, 0], L: h },
  ];
  const pts = [];
  for (let i = 0; i < 4; i++) {
    const f = frames[i];
    const prof = edges[i];
    const prev = edges[(i + 3) % 4];
    const next = edges[(i + 1) % 4];
    const dPrev = prev[prev.length - 1].d;
    const dNext = next[0].d;
    prof.forEach((s, k) => {
      const a0 = k === 0 ? dPrev : s.a0;
      const a1 = k === prof.length - 1 ? f.L - dNext : s.a1;
      for (const a of [a0, a1]) {
        pts.push([f.o[0] + f.dir[0] * a + f.n[0] * s.d, f.o[1] + f.dir[1] * a + f.n[1] * s.d]);
      }
    });
  }
  return cleanPolygon(pts);
}

const close = (a, b, eps = 1e-7) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;

/** Remove duplicate and collinear vertices from a closed polygon. */
export function cleanPolygon(pts, eps = 1e-7) {
  let out = [];
  for (const p of pts) if (!out.length || !close(out[out.length - 1], p, eps)) out.push(p);
  while (out.length > 1 && close(out[0], out[out.length - 1], eps)) out.pop();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length];
      const b = out[i];
      const c = out[(i + 1) % out.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cross) < eps) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Area of a part: outer loop minus holes. */
export function partArea(polys) {
  const [outer, ...holes] = polys;
  return Math.abs(polygonArea(outer)) - holes.reduce((s, h) => s + Math.abs(polygonArea(h)), 0);
}

export function rectPoly(x, y, w, h) {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

export function ellipsePoly(cx, cy, rx, ry, seg = 48) {
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

/**
 * Rectangle with a rounded (semicircular when r = w/2) top. Points are CCW
 * starting at bottom-left: BL, BR, right-top, arc…, left-top.
 */
export function archPoly(x, y, w, h, r = w / 2, seg = 24) {
  r = Math.max(0, Math.min(r, w / 2, h));
  if (r < 1e-6) return rectPoly(x, y, w, h);
  const pts = [[x, y], [x + w, y]];
  const top = y + h - r;
  // right corner arc then straight top then left corner arc
  const arc = (cx, cy, a0, a1) => {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  arc(x + w - r, top, 0, Math.PI / 2);
  arc(x + r, top, Math.PI / 2, Math.PI);
  return cleanPolygon(pts);
}

export function bbox(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) for (const [x, y] of poly) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function translatePolys(polys, dx, dy) {
  return polys.map((p) => p.map(([x, y]) => [x + dx, y + dy]));
}

export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function distToPolys(p, polys) {
  let d = Infinity;
  for (const poly of polys) for (let i = 0; i < poly.length; i++) {
    d = Math.min(d, distToSegment(p, poly[i], poly[(i + 1) % poly.length]));
  }
  return d;
}

/**
 * Join loose segments [[a,b], …] into closed loops by matching endpoints.
 */
export function chainSegments(segs) {
  const key = (p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
  const byPoint = new Map();
  segs.forEach((s, i) => {
    for (const p of s) {
      const k = key(p);
      if (!byPoint.has(k)) byPoint.set(k, []);
      byPoint.get(k).push(i);
    }
  });
  const used = new Array(segs.length).fill(false);
  const loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const start = segs[i][0];
    const loop = [start];
    let cur = segs[i][1];
    let guard = 0;
    while (key(cur) !== key(start) && guard++ < segs.length + 1) {
      loop.push(cur);
      const next = (byPoint.get(key(cur)) || []).find((j) => !used[j]);
      if (next === undefined) break;
      used[next] = true;
      const [a, b] = segs[next];
      cur = key(a) === key(cur) ? b : a;
    }
    loops.push(cleanPolygon(loop, 1e-6));
  }
  return loops;
}

/**
 * Narrowest strip of material in a flat part (mm): from the middle of each
 * edge, straight across the material to the next edge.
 *
 * Big parts (a wall with hundreds of windows, a shell facade) are measured
 * through a uniform grid of edge pieces: each ray only meets the edges near
 * it, searched in growing squares until the nearest hit is certain, and the
 * inside test only counts the crossings to its right. The answer is exactly
 * the all-pairs one. `stats`, when given, gets the work done: { edges,
 * pairs (ray–edge tests), insideSteps (edge crossings tested) }.
 */
/**
 * A short key for a part's outline: two 32-bit FNV-1a hashes over its
 * coordinates (to 1e-6 mm) and the loop lengths. Equal outlines get equal
 * keys; different ones the same key about once in 2^64.
 */
export function shapeKey(polys) {
  let h = 0x811c9dc5, g = 0x01000193, n = 0;
  const mix = (v) => { const w = Math.round(v * 1e6) | 0, f = Math.floor(v * 1e6 / 4294967296) | 0; h = Math.imul(h ^ w, 16777619); h = Math.imul(h ^ f, 16777619); g = Math.imul(g ^ w, 0x5bd1e995) ^ (g >>> 15); g = Math.imul(g ^ f, 0x5bd1e995) ^ (g >>> 15); };
  for (const poly of polys) { mix(poly.length); for (const p of poly) { mix(p[0]); mix(p[1]); n++; } }
  return `${polys.length}:${n}:${(h >>> 0).toString(36)}:${(g >>> 0).toString(36)}`;
}

export function narrowestStrip(polys, stats) {
  const edges = polys.flatMap((poly) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]));
  const work = stats || {};
  work.edges = edges.length; work.pairs = 0; work.insideSteps = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [a] of edges) {
    x0 = Math.min(x0, a[0]); x1 = Math.max(x1, a[0]);
    y0 = Math.min(y0, a[1]); y1 = Math.max(y1, a[1]);
  }
  const W = x1 - x0, H = y1 - y0;
  if (edges.length < 64 || !(W > 0 && H > 0 && Number.isFinite(W) && Number.isFinite(H))) return stripAllPairs(polys, edges, work);
  const loops = polys.map((poly, k) => ({ k, n: poly.length, ccw: signedArea(poly) > 0 }));
  return stripGrid(edges, { x0, y0, W, H }, work, loops);
}
const signedArea = (poly) => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

// how far a ray from edge (a, b) at m along (nx, ny) runs before edge (c, d)
function rayHit(m, nx, ny, c, d) {
  const ex = d[0] - c[0], ey = d[1] - c[1];
  const den = nx * ey - ny * ex;
  if (Math.abs(den) < 1e-12) return Infinity;
  const wx = c[0] - m[0], wy = c[1] - m[1];
  const tt = (wx * ey - wy * ex) / den, uu = (wx * ny - wy * nx) / den;
  return tt > 1e-6 && uu >= -1e-9 && uu <= 1 + 1e-9 ? tt : Infinity;
}

// the ray's start and direction into the material, or null when neither side is inside
function stripRay(a, b, inside) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 0.5) return null;
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
  let right = false; // the material is to the right of a → b
  if (!inside([m[0] + nx * 0.01, m[1] + ny * 0.01])) { nx = -nx; ny = -ny; right = true; }
  if (!inside([m[0] + nx * 0.01, m[1] + ny * 0.01])) return null;
  return { L, m, nx, ny, right };
}

// do segments a–b and c–d touch or cross (end points included)?
function segsMeet(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const on = (p, q, r) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  return (d1 === 0 && on(a, b, c)) || (d2 === 0 && on(a, b, d)) || (d3 === 0 && on(c, d, a)) || (d4 === 0 && on(c, d, b));
}

/** Do any two edges in the grid meet, other than neighbours along one loop? */
function edgesMeet(edges, cells, loopOf, loops) {
  const start = new Int32Array(loops.length);
  for (let k = 1; k < loops.length; k++) start[k] = start[k - 1] + loops[k - 1].n;
  const neighbours = (e, f) => {
    if (loopOf[e] !== loopOf[f]) return false;
    const k = loopOf[e], n = loops[k].n, i = e - start[k], j = f - start[k];
    return Math.abs(i - j) === 1 || Math.abs(i - j) === n - 1 || i === j;
  };
  for (const cell of cells) {
    for (let x = 0; x < cell.length; x++) for (let y = x + 1; y < cell.length; y++) {
      const e = cell[x], f = cell[y]; // a pair sharing several cells is tested in each: cheaper than remembering
      if (neighbours(e, f)) continue;
      if (segsMeet(edges[e][0], edges[e][1], edges[f][0], edges[f][1])) return true;
    }
  }
  return false;
}

function stripAllPairs(polys, edges, work) {
  const nv = polys.reduce((n, l) => n + l.length, 0);
  const inside = (q) => { work.insideSteps += nv; let c = false; for (const poly of polys) if (pointInPolygon(q, poly)) c = !c; return c; };
  let best = Infinity;
  for (const [a, b] of edges) {
    const ray = stripRay(a, b, inside);
    if (!ray) continue;
    let hit = Infinity;
    for (const [c, d] of edges) {
      if (c === a && d === b) continue;
      work.pairs++;
      hit = Math.min(hit, rayHit(ray.m, ray.nx, ray.ny, c, d));
    }
    // only strips whose sides run roughly parallel: a sharp corner isn't a strip
    if (hit < Infinity && hit < ray.L * 4) best = Math.min(best, hit);
  }
  return best;
}

function stripGrid(edges, { x0, y0, W, H }, work, loops) {
  const N = edges.length;
  // about one edge per cell, at most 4096 cells a side
  const cs = Math.max(Math.sqrt((W * H) / N), Math.max(W, H) / 4096);
  const nx = Math.floor(W / cs) + 1, ny = Math.floor(H / cs) + 1;
  const cells = Array.from({ length: nx * ny }, () => []);
  const cx = (x) => Math.max(0, Math.min(nx - 1, Math.floor((x - x0) / cs)));
  const cy = (y) => Math.max(0, Math.min(ny - 1, Math.floor((y - y0) / cs)));
  // each edge goes into the cells its pieces (about a cell long, padded a
  // little for rounding and the hit test's tolerance) overlap
  edges.forEach(([a, b], e) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / cs)), pad = Math.max(cs * 1e-3, L * 1e-8);
    for (let k = 0; k < n; k++) {
      const s = k / n, t = (k + 1) / n;
      const px = a[0] + (b[0] - a[0]) * s, py = a[1] + (b[1] - a[1]) * s;
      const qx = a[0] + (b[0] - a[0]) * t, qy = a[1] + (b[1] - a[1]) * t;
      for (let j = cy(Math.min(py, qy) - pad), j1 = cy(Math.max(py, qy) + pad); j <= j1; j++) {
        for (let i = cx(Math.min(px, qx) - pad), i1 = cx(Math.max(px, qx) + pad); i <= i1; i++) {
          const cell = cells[j * nx + i];
          if (cell[cell.length - 1] !== e) cell.push(e);
        }
      }
    }
  });
  const seen = new Int32Array(N).fill(-1);
  let stamp = 0;
  // the crossings of a ray to the right of q, as pointInPolygon counts them
  // per loop. A closed loop crosses the row an even number of times, so the
  // crossings at or left of q have the same parity: count whichever side is shorter.
  const inside = (q) => {
    const [x, y] = q;
    if (!(y >= y0 && y <= y0 + H)) return false;
    const me = ++stamp;
    let c = false;
    const row = cy(y) * nx, at = cx(x), toLeft = at < nx / 2;
    for (let i = at; toLeft ? i >= 0 : i < nx; toLeft ? i-- : i++) {
      for (const e of cells[row + i]) {
        if (seen[e] === me) continue;
        seen[e] = me;
        work.insideSteps++;
        const [[xj, yj], [xi, yi]] = edges[e];
        if (yi > y !== yj > y && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) !== toLeft) c = !c;
      }
    }
    return c;
  };
  // A loop has material on the same side all the way round, so the inside
  // test (a scan across the grid) runs once per loop, on its first edge long
  // enough to measure, and the loop's winding gives the side of the rest.
  // 1: material on the left of a → b, -1: on the right, 0: on neither.
  // That holds only while no two edges meet (other than neighbours in a
  // loop): overlapping holes, say, flip the side part way round. Any meeting
  // and every edge gets its own inside test, as before.
  const loopOf = new Int32Array(N), sideOf = new Map();
  for (let e = 0, k = 0; k < loops.length; k++) for (let i = 0; i < loops[k].n; i++) loopOf[e++] = k;
  const simple = loops && !edgesMeet(edges, cells, loopOf, loops);
  const side = (e) => {
    if (!simple) return null;
    const k = loopOf[e];
    if (!sideOf.has(k)) {
      sideOf.set(k, null); // no edge long enough yet
      for (let f = e; f < N && loopOf[f] === k; f++) {
        const [a, b] = edges[f];
        const ray = stripRay(a, b, inside);
        if (!ray && Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5) continue;
        if (!ray) { sideOf.set(k, 0); break; }
        // 1: the material is on the loop's inside (its left when it winds anticlockwise), -1: outside
        sideOf.set(k, !ray.right === loops[k].ccw ? 1 : -1);
        break;
      }
    }
    const v = sideOf.get(k);
    return v ? (loops[k].ccw ? v : -v) : v;
  };
  const rayOf = (a, b, e) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.5) return null;
    const s = side(e);
    if (s === null) return stripRay(a, b, inside); // a loop with no edge to measure from
    if (!s) return null;
    return { L, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], nx: (-(b[1] - a[1]) / L) * s, ny: ((b[0] - a[0]) / L) * s };
  };
  const span = Math.max(W, H) + cs;
  let best = Infinity;
  edges.forEach(([a, b], e) => {
    const ray = rayOf(a, b, e);
    if (!ray) return;
    const { m } = ray;
    // a hit nearer than r lies within r of m (in x and in y), so once the
    // nearest hit found is no further than the square searched, it is the
    // nearest of all; past min(best, 4 L) a hit can't change the answer
    const reach = Math.min(best, ray.L * 4);
    const me = ++stamp;
    let hit = Infinity;
    for (let r = cs; ; r *= 2) {
      for (let j = cy(m[1] - r), j1 = cy(m[1] + r); j <= j1; j++) {
        for (let i = cx(m[0] - r), i1 = cx(m[0] + r); i <= i1; i++) {
          for (const e of cells[j * nx + i]) {
            if (seen[e] === me) continue;
            seen[e] = me;
            const [c, d] = edges[e];
            if (c === a && d === b) continue;
            work.pairs++;
            hit = Math.min(hit, rayHit(m, ray.nx, ray.ny, c, d));
          }
        }
      }
      if (hit <= r || r >= reach || r >= span) break;
    }
    if (hit < Infinity && hit < ray.L * 4) best = Math.min(best, hit);
  });
  return best;
}
