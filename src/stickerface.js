// A sticker that fits a face of a catalogue piece: the face's size and outline
// in the frame the 3D views draw stickers in (preview3d.js stickerFrames), so
// the printed sticker and the one on screen line up.
import { STICKER_INSET } from './pieces/custom.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

const area = (pts) => Math.abs(pts.reduce((t, p, i) => { const q = pts[(i + 1) % pts.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

/** The convex hull of 2D points (a face's finger-joint teeth smooth out to its edge). */
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && turn(lo.at(-2), lo.at(-1), q) <= 1e-9) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && turn(hi.at(-2), hi.at(-1), q) <= 1e-9) hi.pop(); hi.push(q); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/**
 * The sticker for the 3D faces `list` ([{ polys, n }], n pointing out of the
 * side the sticker is on): { w, h, polys } in mm, y up, inset STICKER_INSET,
 * or null when they make no face a sticker can lie on (a slope of several
 * planes) or one too small. A flat face's sticker follows its outline and its
 * holes; a curved side's is the strip unrolled round it.
 */
export function faceSticker(list) {
  if (!list.length) return null;
  const n0 = list[0].n;
  const flat = list.every((e) => dot(e.n, n0) > 0.999);
  const vertical = (n) => Math.abs(n[2]) < 0.9;
  const span = (pts, a) => pts.reduce((r, p) => { const k = dot(p, a); return [Math.min(r[0], k), Math.max(r[1], k)]; }, [Infinity, -Infinity]);
  let W, H, rings;
  if (flat) {
    const v = vertical(n0) ? normalize([-n0[0] * n0[2], -n0[1] * n0[2], 1 - n0[2] * n0[2]]) : n0[2] > 0 ? [0, 1, 0] : [0, -1, 0];
    const u = cross(v, n0);
    const [u0, u1] = span(list.flatMap((e) => e.polys[0]), u), [v0, v1] = span(list.flatMap((e) => e.polys[0]), v);
    [W, H] = [u1 - u0, v1 - v0];
    const at = (p) => [dot(p, u) - u0, dot(p, v) - v0];
    // finger-joint teeth smooth out to the hull; a real notch or L shape keeps its outline
    const outer = list.length === 1 ? list[0].polys[0].map(at) : null, round = outer && hull(outer);
    rings = outer ? [area(outer) > 0.9 * area(round) ? round : outer, ...list[0].polys.slice(1).map((r) => r.map(at))] : null;
  } else {
    if (!list.every((e) => vertical(e.n))) return null;
    const up = [0, 0, 1];
    [W, H] = [list.reduce((t, e) => { const [a, b] = span(e.polys[0], cross(up, e.n)); return t + b - a; }, 0), (([a, b]) => b - a)(span(list.flatMap((e) => e.polys[0]), up))];
  }
  const w = W - 2 * STICKER_INSET, h = H - 2 * STICKER_INSET;
  if (!(w > 0.5 && h > 0.5)) return null;
  const fit = ([x, y]) => [Math.min(w, Math.max(0, (x / W) * w)), Math.min(h, Math.max(0, (y / H) * h))];
  return { w, h, polys: rings ? rings.map((r) => r.map(fit)) : [[[0, 0], [w, 0], [w, h], [0, h]]] };
}
