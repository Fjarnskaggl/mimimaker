// Custom pieces: the ones a person makes in the piece builder. A custom piece
// is a small record kept in the kit (kit.customPieces) — its shape, outline,
// where it sits, its size and the pictures on its faces — and customPieceDef()
// turns it into ordinary declarative piece data (README.md in this folder),
// so it is loaded, compiled, cut and checked exactly like a catalogue piece.
//
// Pictures live in kit.images as { src: data URL, w, h } (pixels), keyed by an
// id such as "img-3f9a…". A sticker names a picture and how it fills its face.

/** What the builder can make. */
export const CUSTOM_SHAPES = ['flat', 'block', 'round', 'cutout'];
/** Outlines of a flat. */
export const OUTLINES = ['rect', 'arch', 'oval'];
/** How a flat on the floor sits: stood up in a little base, or lying down like a rug. */
export const STANDS = ['up', 'lie'];
export const STICKER_FITS = ['fill', 'fit', 'repeat'];
/** The theme custom pieces are listed under in the library. */
export const CUSTOM_THEME = 'My pieces';
export const MAX_CUSTOM_PIECES = 50;
export const MAX_IMAGES = 60;
/** A picture's data URL may be this long (about 3 MB): the builder shrinks pictures far below it. */
export const MAX_IMAGE_CHARS = 4_000_000;
/** A sticker sits this far inside each edge of its face, so it never hangs over a joint (mm). */
export const STICKER_INSET = 0.3;
/** Size limits in real-world cm. */
export const SIZE_RANGE = [3, 300];
const LABEL_MAX = 60;

import { archPoly, ellipsePoly, rectPoly } from '../geometry.js';

const ID_RE = /^custom-[a-z0-9]{1,24}$/;
const IMAGE_ID_RE = /^img-[a-z0-9]{1,40}$/;
const IMAGE_SRC_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The faces a custom piece can take a sticker on, in the order the builder shows them. */
export function customFaces(cp) {
  if (cp.shape === 'block') return ['front', 'back', 'left', 'right', 'top', 'bottom'];
  if (cp.shape === 'round') return ['side', 'top'];
  return cp.placement === 'wall' ? ['front'] : ['front', 'back']; // a wall flat's back is glued to the wall
}
/** A flat or a cutout: one layer of card, on a wall, standing in a base or lying down. */
const flatLike = (cp) => cp.shape === 'flat' || cp.shape === 'cutout';
/** A cutout's outline height over its width (its picture's proportions); 1 without a trace. */
const aspectOf = (cp) => (cp.trace?.aspect > 0 ? cp.trace.aspect : 1);

const DEFAULT_SIZE = {
  block: { w: 40, d: 30, h: 25 },
  round: { w: 20, d: 20, h: 25 },
  'flat-wall': { w: 40, h: 30 },
  'flat-up': { w: 30, d: 10, h: 40 },
  'flat-lie': { w: 60, d: 40 },
  // a cutout's width sets its height (its picture's proportions): it has no height of its own
  'cutout-wall': { w: 30 },
  'cutout-up': { w: 30, d: 10 },
  'cutout-lie': { w: 40 },
};
const sizeKey = (cp) => (flatLike(cp) ? `${cp.shape}-${cp.placement === 'wall' ? 'wall' : cp.stand}` : cp.shape);
/** The size settings (cm) a custom piece has: w, d, h, or fewer for a flat. */
export const customSizeKeys = (cp) => Object.keys(DEFAULT_SIZE[sizeKey(cp)]);

function randomId() {
  try { return [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10); } catch { return Math.random().toString(36).slice(2, 12); }
}

/** A new custom piece of the given shape, with sensible defaults. */
export function newCustomPiece(shape = 'block', opts = {}) {
  const cp = {
    id: opts.id ?? `custom-${randomId()}`,
    label: opts.label ?? ({ flat: 'My sign', block: 'My box', round: 'My tin', cutout: 'My cut-out' }[shape] || 'My piece'),
    shape: CUSTOM_SHAPES.includes(shape) ? shape : 'block',
    placement: shape === 'round' ? 'floor' : opts.placement === 'wall' ? 'wall' : opts.placement === 'floor' ? 'floor' : shape === 'flat' ? 'wall' : 'floor',
    mat: opts.mat === 'card' || opts.mat === 'board' ? opts.mat : shape === 'flat' || shape === 'cutout' ? 'card' : 'board',
    stickers: {},
  };
  if (cp.shape === 'flat') cp.outline = OUTLINES.includes(opts.outline) ? opts.outline : 'rect';
  if (flatLike(cp) && cp.placement === 'floor') cp.stand = STANDS.includes(opts.stand) ? opts.stand : 'up';
  if (cp.shape === 'cutout') {
    // traced round its picture's see-through background (traceAlpha); a fresh one gets a round blob
    if (typeof opts.image === 'string' && IMAGE_ID_RE.test(opts.image)) cp.image = opts.image;
    const trace = opts.trace === undefined ? defaultTrace(cp.placement === 'floor' && cp.stand === 'up') : opts.trace;
    if (validTrace(trace)) cp.trace = structuredClone(trace);
  }
  for (const [k, v] of Object.entries(DEFAULT_SIZE[sizeKey(cp)])) cp[k] = isNum(opts[k]) ? clamp(opts[k], ...SIZE_RANGE) : v;
  if (cp.shape === 'cutout' && cp.image) cp.stickers.front = { image: cp.image, fit: 'fill', zoom: 1, x: 0.5, y: 0.5, ...(cp.trace ? { crop: cp.trace.crop } : {}) };
  return cp;
}

/** A trace as stored: { pts: [[u, v]…] in [0, 1] (v up), crop: [x0, y0, x1, y1] of the picture, aspect, foot }. */
function validTrace(t) {
  if (!isObj(t) || !Array.isArray(t.pts) || t.pts.length < 3 || t.pts.length > MAX_TRACE_POINTS) return false;
  if (!t.pts.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => isNum(v) && v >= 0 && v <= 1))) return false;
  if (!Array.isArray(t.crop) || t.crop.length !== 4 || !t.crop.every((v) => isNum(v) && v >= -1 && v <= 2) || !(t.crop[2] > t.crop[0] && t.crop[3] > t.crop[1])) return false;
  return isNum(t.aspect) && t.aspect > 0.01 && t.aspect < 100 && (t.foot === undefined || typeof t.foot === 'boolean');
}

let defaultTraces = null;
function defaultTrace(foot) {
  defaultTraces ||= [false, true].map((f) => {
    const n = 48, a = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) a[y * n + x] = Math.hypot((x + 0.5 - 24) / 20, (y + 0.5 - 24) / 16) <= 1 ? 255 : 0;
    return traceAlpha(a, n, n, { foot: f });
  });
  return defaultTraces[foot ? 1 : 0];
}

// ------------------------------------------------------------ tracing
/** At most this many corners in a traced outline. */
export const MAX_TRACE_POINTS = 200;

/**
 * Trace round the opaque part of a picture: `alpha` is its alpha channel
 * (0–255, w × h, row by row, a small copy of the picture). The outline goes
 * a little outside the picture (a margin, as a sticker's white border),
 * fills its holes and keeps its biggest island. With `foot`, a bar is added
 * under the middle half, so the outline has a flat bottom there for a
 * standing piece's tab. Returns { pts (v up, 0–1 over the outline's frame),
 * crop (the frame as fractions of the picture), aspect (frame height ÷
 * width), foot }, or null when the picture has nothing opaque.
 */
export function traceAlpha(alpha, w, h, { foot = false, margin = null } = {}) {
  const r = margin ?? Math.max(1, Math.round(0.02 * Math.max(w, h)));
  const P = r + 1, extra = foot ? Math.max(4, Math.round(0.1 * h)) : 0;
  const W = w + 2 * P, H = h + 2 * P + extra;
  const at = (x, y) => y * W + x;
  let g = new Uint8Array(W * H);
  let any = false;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 127) { g[at(x + P, y + P)] = 1; any = true; }
  if (!any) return null;
  // margin: grow by r cells (round)
  const disk = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r) disk.push([dx, dy]);
  const grown = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!g[at(x, y)]) continue;
    for (const [dx, dy] of disk) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) grown[at(X, Y)] = 1; }
  }
  g = grown;
  const flood = (start, ok) => { // cells reached from `start` over cells where ok()
    const seen = new Uint8Array(W * H), stack = [...start];
    for (const i of start) seen[i] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      for (const [X, Y] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = at(X, Y);
        if (!seen[j] && ok(j)) { seen[j] = 1; stack.push(j); }
      }
    }
    return seen;
  };
  // fill holes: whatever the outside can't reach is inside
  const border = [];
  for (let x = 0; x < W; x++) { if (!g[at(x, 0)]) border.push(at(x, 0)); if (!g[at(x, H - 1)]) border.push(at(x, H - 1)); }
  for (let y = 0; y < H; y++) { if (!g[at(0, y)]) border.push(at(0, y)); if (!g[at(W - 1, y)]) border.push(at(W - 1, y)); }
  const outside = flood(border, (j) => !g[j]);
  for (let i = 0; i < g.length; i++) g[i] = outside[i] ? 0 : 1;
  // the biggest island
  const keepBiggest = () => {
    const done = new Uint8Array(W * H);
    let best = null, bestN = 0;
    for (let i = 0; i < g.length; i++) {
      if (!g[i] || done[i]) continue;
      const isl = flood([i], (j) => g[j] === 1);
      let n = 0;
      for (let j = 0; j < isl.length; j++) if (isl[j]) { done[j] = 1; n++; }
      if (n > bestN) { bestN = n; best = isl; }
    }
    for (let i = 0; i < g.length; i++) g[i] = best[i] ? 1 : 0;
  };
  keepBiggest();
  const box = () => {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[at(x, y)]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return [x0, y0, x1, y1];
  };
  let [x0, y0, x1, y1] = box();
  let bottom = null;
  if (foot) {
    // a bar under the middle half, joined up to the shape above it
    const bw = x1 - x0 + 1, cA = x0 + Math.floor(0.25 * bw), cB = x0 + Math.ceil(0.75 * bw) - 1;
    const rows = Math.max(3, Math.round(0.08 * (y1 - y0 + 1)));
    for (let x = cA; x <= cB; x++) {
      for (let y = y1 + 1; y <= Math.min(H - 1, y1 + rows); y++) g[at(x, y)] = 1;
      let y = y1;
      while (y >= y0 && !g[at(x, y)]) y--;
      if (y >= y0) for (let k = y + 1; k <= y1; k++) g[at(x, k)] = 1;
    }
    keepBiggest();
    [x0, y0, x1, y1] = box();
    bottom = y1 + 1; // the bar's flat bottom, in corner coordinates
  }
  // the outline: cell edges with the shape on their right (clockwise, y down), followed round
  const out = new Map();
  const edge = (a, b) => { const k = `${a[0]},${a[1]}`; if (!out.has(k)) out.set(k, []); out.get(k).push([a, b]); };
  const on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && g[at(x, y)] === 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!on(x, y)) continue;
    if (!on(x, y - 1)) edge([x, y], [x + 1, y]);
    if (!on(x + 1, y)) edge([x + 1, y], [x + 1, y + 1]);
    if (!on(x, y + 1)) edge([x + 1, y + 1], [x, y + 1]);
    if (!on(x - 1, y)) edge([x, y + 1], [x, y]);
  }
  let first = null;
  for (const list of out.values()) { first = list[0]; break; }
  const loop = [];
  let e = first;
  for (let guard = 0; e && guard < 4 * W * H; guard++) {
    loop.push(e[0]);
    const list = out.get(`${e[1][0]},${e[1][1]}`);
    if (!list?.length) break;
    // at a pinch, turn right: it keeps an island's outline to itself
    const d = [e[1][0] - e[0][0], e[1][1] - e[0][1]], right = [-d[1], d[0]];
    let k = list.findIndex((n) => n[1][0] - n[0][0] === right[0] && n[1][1] - n[0][1] === right[1]);
    if (k < 0) k = list.findIndex((n) => n[1][0] - n[0][0] === d[0] && n[1][1] - n[0][1] === d[1]);
    if (k < 0) k = 0;
    const next = list.splice(k, 1)[0];
    if (next === first) break;
    e = next;
  }
  // corners only
  let pts = loop.filter((p, i) => {
    const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
  // simplify, keeping the foot's bottom corners where they are
  for (let eps = 0.75; ; eps *= 1.4) {
    const s = simplifyRing(pts, eps, bottom == null ? () => false : (p) => p[1] === bottom);
    if (s.length <= MAX_TRACE_POINTS || eps > 50) { pts = s; break; }
  }
  const fw = x1 + 1 - x0, fh = y1 + 1 - y0;
  const round4 = (v) => Math.round(v * 1e4) / 1e4;
  return {
    pts: pts.map(([x, y]) => [round4((x - x0) / fw), round4((y1 + 1 - y) / fh)]),
    crop: [(x0 - P) / w, (y0 - P) / h, (x1 + 1 - P) / w, (y1 + 1 - P) / h].map(round4),
    aspect: round4(fh / fw),
    foot,
  };
}

/** Douglas–Peucker round a closed ring; anchor(p) points are always kept. */
function simplifyRing(pts, eps, anchor) {
  if (pts.length <= 4) return pts;
  let keep = pts.map((p) => anchor(p));
  if (!keep.some(Boolean)) {
    // split at the first point and the one farthest from it
    let far = 0, fd = -1;
    pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > fd) { fd = d; far = i; } });
    keep[0] = true; keep[far] = true;
  }
  const n = pts.length, idx = keep.map((k, i) => (k ? i : -1)).filter((i) => i >= 0);
  const mark = new Array(n).fill(false);
  idx.forEach((i) => { mark[i] = true; });
  const dp = (a, b) => { // indexes round the ring from a to b
    const A = pts[a % n], B = pts[b % n];
    let best = -1, bd = eps;
    for (let i = a + 1; i < b; i++) {
      const p = pts[i % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const d = L ? Math.abs((B[0] - A[0]) * (A[1] - p[1]) - (A[0] - p[0]) * (B[1] - A[1])) / L : Math.hypot(p[0] - A[0], p[1] - A[1]);
      if (d > bd) { bd = d; best = i; }
    }
    if (best < 0) return;
    mark[best % n] = true;
    dp(a, best); dp(best, b);
  };
  idx.forEach((a, k) => { const b = k + 1 < idx.length ? idx[k + 1] : idx[0] + n; dp(a, b); });
  return pts.filter((_, i) => mark[i]);
}

// ------------------------------------------------------------ piece data
const num = (key, label) => ({ key, label, type: 'number', min: SIZE_RANGE[0], max: SIZE_RANGE[1], step: 1, unit: 'cm' });
const LABELS = { w: 'Width', d: 'Depth', h: 'Height' };
const DEG = Math.PI / 180;
const f = (v) => String(Math.round(v * 1e6) / 1e6);

/** An outline as piece shapes over [0, W] × [0, H] (W and H are expressions). */
function outlineShape(outline, W, H) {
  if (outline === 'arch') return { arch: [0, 0, W, H] };
  if (outline === 'oval') return { ellipse: [`${W} / 2`, `${H} / 2`, `${W} / 2`, `${H} / 2`, 48] };
  return { rect: [0, 0, W, H] };
}

/**
 * A standing flat's outline with a tab under it that drops through the slot
 * in its base: the body is W × H from y = sh up, the tab tw wide from y = 0.
 */
function standingOutline(outline) {
  const L = '(W - tw) / 2', R = '(W + tw) / 2';
  if (outline === 'oval') {
    // the tab meets the oval where it leaves it, then the oval from -60° round to 240°
    const yE = 'sh + H / 2 - H / 2 * sqrt(1 - (tw / W) * (tw / W))';
    const pts = [[R, 0], [R, yE]];
    for (let a = -60; a <= 240; a += 10) pts.push([`W / 2 + W / 2 * ${f(Math.cos(a * DEG))}`, `sh + H / 2 + H / 2 * ${f(Math.sin(a * DEG))}`]);
    pts.push([L, yE], [L, 0]);
    return { poly: pts };
  }
  const pts = [[L, 0], [R, 0], [R, 'sh'], ['W', 'sh']];
  if (outline === 'arch') {
    // the same arch as archPoly: a quarter circle at each top corner, round
    // when the panel is tall enough, a straight top between them when not
    for (let a = 0; a <= 90; a += 10) pts.push([`W - Ra + Ra * ${f(Math.cos(a * DEG))}`, `sh + H - Ra + Ra * ${f(Math.sin(a * DEG))}`]);
    for (let a = 90; a <= 180; a += 10) pts.push([`Ra + Ra * ${f(Math.cos(a * DEG))}`, `sh + H - Ra + Ra * ${f(Math.sin(a * DEG))}`]);
  } else pts.push(['W', 'sh + H'], [0, 'sh + H']);
  pts.push([0, 'sh'], [L, 'sh']);
  return { poly: pts };
}

/** A flat's outline over [0, W] × [0, H]: its outline, or a cutout's trace. */
function shapeOf(cp, W, H) {
  if (cp.shape !== 'cutout') return outlineShape(cp.outline, W, H);
  if (!cp.trace) return outlineShape('rect', W, H);
  return { poly: cp.trace.pts.map(([u, v]) => [`${f(u)} * ${W}`, `${f(v)} * ${H}`]) };
}

/**
 * A standing cutout's trace with the tab under it: the trace's foot has a
 * flat bottom across its middle half, and the tab drops from there. A trace
 * without one stands as a rectangle.
 */
function standingTrace(trace) {
  const pts = trace?.pts || [];
  const k = pts.findIndex((p, i) => { const q = pts[(i + 1) % pts.length]; return p[1] === 0 && q[1] === 0 && Math.min(p[0], q[0]) <= 0.25 + 1e-9 && Math.max(p[0], q[0]) >= 0.75 - 1e-9; });
  if (!trace?.foot || k < 0) return standingOutline('rect');
  const L = '(W - tw) / 2', R = '(W + tw) / 2';
  const out = [];
  pts.forEach(([u, v], i) => {
    out.push([`${f(u)} * W`, `sh + ${f(v)} * H`]);
    if (i !== k) return;
    const ltr = pts[(k + 1) % pts.length][0] > u;
    out.push(...(ltr ? [[L, 'sh'], [L, 0], [R, 0], [R, 'sh']] : [[R, 'sh'], [R, 0], [L, 0], [L, 'sh']]));
  });
  return { poly: out };
}

/** The declarative piece data for a custom piece (see README.md). */
export function customPieceDef(cp) {
  const keys = customSizeKeys(cp);
  const name = cp.label;
  const def = {
    id: cp.id, label: cp.label, theme: CUSTOM_THEME, placement: cp.placement, mat: cp.mat,
    tags: ['custom', cp.shape], difficulty: 1,
    params: keys.map((k) => num(k, LABELS[k])),
    defaults: Object.fromEntries(keys.map((k) => [k, cp[k]])),
  };
  if (cp.shape === 'block') {
    def.size = ['w', 'd', 'h'];
    def.components = [{ kind: 'box', name, size: ['w', 'd', 'h'], faces: 'all' }];
  } else if (cp.shape === 'round') {
    def.size = ['w', 'd', 'h'];
    def.components = [{ kind: 'prism', name, outline: { ellipse: ['w / 2', 'd / 2', 'w / 2', 'd / 2', 48] }, h: 'h' }];
  } else if (cp.placement === 'wall') {
    const H = cp.shape === 'cutout' ? `w * ${f(aspectOf(cp))}` : 'h'; // a cutout's width sets its height
    def.size = ['w', 0, H];
    def.components = [{ kind: 'flat', name, wall: true, surface: true, polys: [shapeOf(cp, 'w', `(${H})`)] }];
  } else if (cp.stand === 'lie') {
    const D = cp.shape === 'cutout' ? `w * ${f(aspectOf(cp))}` : 'd';
    def.size = ['w', D, 0];
    def.components = [{ kind: 'flat', name, plane: { floor: { z: 0.05 } }, surface: true, polys: [shapeOf(cp, 'w', `(${D})`)] }];
  } else {
    // stood up in a little base box: a tab under the panel drops through a
    // slot in the base's top and rests on its bottom
    def.size = ['w', 'd', 'h'];
    def.let = {
      slot: 'max(1.5, t + 0.3)', W: 'max(w, 4 * mf)', B: 'max(d, slot + 2 * (mf + t) + 1)',
      bh: 'max(h * 0.12, 2 * t + mf, 3 * mf)', H: 'max(h - bh, 2 * mf)', sh: 'bh - t',
      tw: 'min(W / 2, max(2 * mf, W * 0.4))', Ra: 'min(H, W / 2)',
    };
    if (cp.shape === 'cutout') {
      // the panel is as tall as the picture's proportions make it; the base is a share of that
      const a = f(aspectOf(cp));
      def.size = ['w', 'd', `w * ${a} / 0.88`];
      Object.assign(def.let, { H: `max(W * ${a}, 2 * mf)`, bh: 'max(H * 0.136, 2 * t + mf, 3 * mf)' });
      def.let = { slot: def.let.slot, W: def.let.W, B: def.let.B, H: def.let.H, bh: def.let.bh, sh: def.let.sh, tw: def.let.tw, Ra: def.let.Ra };
    }
    def.components = [
      { kind: 'box', name: 'Base', size: ['W', 'B', 'bh'], faces: 'all', holes: { top: [{ rect: ['(W - tw) / 2 - 0.2', '(B - slot) / 2', 'tw + 0.4', 'slot'] }] } },
      { kind: 'flat', name, plane: { upright: { y: '(B - t) / 2', z: 't' } }, polys: [cp.shape === 'cutout' ? standingTrace(cp.trace) : standingOutline(cp.outline)] },
    ];
  }
  if (flatLike(cp) && cp.placement === 'wall') def.note = 'Glue it flat to the wall with a glue stick.';
  return def;
}

// ---------------------------------------------------------- cleaning input
/** Pictures that are safe to keep: png, jpeg or webp data URLs with good ids and sizes. */
export function cleanImages(raw, bad = () => {}) {
  if (raw === undefined) return {};
  if (!isObj(raw)) { bad('images', 'must be an object'); return {}; }
  const out = {};
  for (const [id, img] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_IMAGES) { bad('images', `has more than ${MAX_IMAGES} pictures; the rest are left out`); break; }
    if (!IMAGE_ID_RE.test(id)) { bad(`images.${id}`, 'is not a picture id'); continue; }
    if (!isObj(img) || typeof img.src !== 'string' || img.src.length > MAX_IMAGE_CHARS || !IMAGE_SRC_RE.test(img.src)) { bad(`images.${id}.src`, 'must be a PNG, JPEG or WebP picture'); continue; }
    if (!(isNum(img.w) && img.w >= 1 && img.w <= 20000 && isNum(img.h) && img.h >= 1 && img.h <= 20000)) { bad(`images.${id}`, 'must give its size in pixels'); continue; }
    out[id] = { src: img.src, w: Math.round(img.w), h: Math.round(img.h), ...(typeof img.name === 'string' ? { name: img.name.slice(0, LABEL_MAX) } : {}) };
  }
  return out;
}

function cleanSticker(s, faceOk) {
  if (!isObj(s) || !faceOk(s.image)) return null;
  const out = { image: s.image, fit: STICKER_FITS.includes(s.fit) ? s.fit : 'fill' };
  out.zoom = isNum(s.zoom) ? clamp(s.zoom, 1, 8) : 1;
  out.x = isNum(s.x) ? clamp(s.x, 0, 1) : 0.5;
  out.y = isNum(s.y) ? clamp(s.y, 0, 1) : 0.5;
  if (Array.isArray(s.crop) && s.crop.length === 4 && s.crop.every((v) => isNum(v) && v >= -1 && v <= 2) && s.crop[2] > s.crop[0] && s.crop[3] > s.crop[1]) out.crop = s.crop.slice();
  return out;
}

/** The faces of a catalogue piece a sticker can be on: its part's index and face, as "0:front". */
export const ITEM_STICKER_KEY = /^\d{1,3}:[a-z]{1,12}$/;
/** At most this many stickers on one piece in the room. */
export const MAX_ITEM_STICKERS = 64;

/** A placed piece's stickers ({ "0:front": sticker }), cleaned: good face keys and pictures the kit has. */
export function cleanItemStickers(raw, images = {}, bad = () => {}) {
  if (!isObj(raw)) { bad('stickers', 'must be an object'); return {}; }
  const out = {};
  for (const [key, s] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_ITEM_STICKERS) { bad('stickers', `has more than ${MAX_ITEM_STICKERS}; the rest are left out`); break; }
    if (!ITEM_STICKER_KEY.test(key)) { bad(`stickers.${key}`, 'is not a face like 0:front'); continue; }
    const st = cleanSticker(s, (id) => typeof id === 'string' && Object.hasOwn(images, id));
    if (st) out[key] = st;
    else bad(`stickers.${key}`, 'needs a picture the kit has');
  }
  return out;
}

/**
 * The kit's custom pieces, cleaned: known shapes and outlines, sizes in range,
 * labels as short text, and only stickers whose pictures the kit has.
 */
export function cleanCustomPieces(raw, images, bad = () => {}) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) { bad('customPieces', 'must be a list'); return []; }
  if (raw.length > MAX_CUSTOM_PIECES) bad('customPieces', `has ${raw.length} pieces; only the first ${MAX_CUSTOM_PIECES} are kept`);
  const seen = new Set();
  const out = [];
  raw.slice(0, MAX_CUSTOM_PIECES).forEach((cp, i) => {
    const at = (k) => `customPieces[${i}]${k ? `.${k}` : ''}`;
    if (!isObj(cp) || typeof cp.id !== 'string' || !ID_RE.test(cp.id)) { bad(at('id'), 'must be an id like custom-ab12'); return; }
    if (seen.has(cp.id)) { bad(at('id'), `repeats ${cp.id}`); return; }
    if (!CUSTOM_SHAPES.includes(cp.shape)) { bad(at('shape'), `must be one of ${CUSTOM_SHAPES.join(', ')}`); return; }
    seen.add(cp.id);
    let label = typeof cp.label === 'string' ? cp.label.replace(/[<>]/g, '').trim() : '';
    if (label.length > LABEL_MAX) { bad(at('label'), `is longer than ${LABEL_MAX} characters`); label = label.slice(0, LABEL_MAX); }
    if (cp.outline !== undefined && !OUTLINES.includes(cp.outline)) bad(at('outline'), `must be one of ${OUTLINES.join(', ')}`);
    const c = newCustomPiece(cp.shape, { ...cp, label: label || 'My piece', w: undefined, d: undefined, h: undefined, image: undefined, trace: cp.shape === 'cutout' ? (cp.trace ?? null) : undefined });
    if (cp.shape === 'cutout') {
      if (cp.trace !== undefined && !c.trace) bad(at('trace'), 'is not an outline; the cutout is cut as a rectangle');
      if (typeof cp.image === 'string' && Object.hasOwn(images, cp.image)) c.image = cp.image;
      else if (cp.image !== undefined) bad(at('image'), 'needs a picture the kit has');
    }
    for (const k of customSizeKeys(c)) {
      if (!(k in cp)) continue;
      if (!isNum(cp[k])) bad(at(k), 'must be a number of cm');
      else if (cp[k] < SIZE_RANGE[0] || cp[k] > SIZE_RANGE[1]) { bad(at(k), `must be from ${SIZE_RANGE[0]} to ${SIZE_RANGE[1]} cm`); c[k] = clamp(cp[k], ...SIZE_RANGE); } else c[k] = cp[k];
    }
    const faces = customFaces(c);
    if (isObj(cp.stickers)) {
      for (const [face, s] of Object.entries(cp.stickers)) {
        if (!faces.includes(face)) continue;
        const st = cleanSticker(s, (id) => typeof id === 'string' && Object.hasOwn(images, id));
        if (st) c.stickers[face] = st;
        else bad(at(`stickers.${face}`), 'needs a picture the kit has');
      }
    }
    out.push(c);
  });
  return out;
}

// -------------------------------------------------------------- stickers
/** Dots per inch a picture prints at on its sticker (w, h in mm; fit: fill, fit or repeat). */
export function stickerDpi(sticker, image) {
  if (!image?.w || !image?.h || !(sticker.w > 0) || !(sticker.h > 0)) return 0;
  const zoom = sticker.zoom || 1;
  const c = sticker.crop || [0, 0, 1, 1]; // a cutout's sticker shows only its outline's part of the picture
  const across = (image.w * (c[2] - c[0])) / (sticker.w / 25.4), down = (image.h * (c[3] - c[1])) / (sticker.h / 25.4);
  // fill covers the face (the picture is cropped): the direction it is
  // stretched most in sets it; fit and repeat show the whole picture
  return (sticker.fit === 'fill' ? Math.min(across, down) : Math.max(across, down)) / zoom;
}

/** What a print quality means to a person: sharp, fine, or soft. */
export function dpiVerdict(dpi) {
  if (dpi >= 250) return 'Sharp';
  if (dpi >= 150) return 'Fine';
  return 'Soft';
}

/**
 * A sticker's size and outline (mm, y up, inset STICKER_INSET from the face's
 * edges) for one face of a custom piece built at model sizes `p` (w, d, h in
 * mm) in a material of thickness t whose cutter's least feature is mf. Null
 * when the face is too small to take one.
 */
export function stickerShape(cp, face, p, { t = 1.5, mf = 3 } = {}) {
  let W, H, outline = 'rect';
  if (cp.shape === 'block') {
    [W, H] = face === 'top' || face === 'bottom' ? [p.w, p.d] : face === 'left' || face === 'right' ? [p.d, p.h] : [p.w, p.h];
  } else if (cp.shape === 'round') {
    if (face === 'side') {
      const ring = ellipsePoly(p.w / 2, p.d / 2, p.w / 2, p.d / 2, 48);
      W = ring.reduce((sum, q, i) => { const r = ring[(i + 1) % ring.length]; return sum + Math.hypot(r[0] - q[0], r[1] - q[1]); }, 0);
      H = p.h;
    } else { [W, H] = [p.w, p.d]; outline = 'oval'; }
  } else {
    outline = cp.shape === 'cutout' ? (cp.trace ? 'trace' : 'rect') : cp.outline;
    if (cp.shape === 'cutout') {
      // as customPieceDef: its width sets its height
      W = cp.placement === 'floor' && cp.stand === 'up' ? Math.max(p.w, 4 * mf) : p.w;
      H = cp.placement === 'floor' && cp.stand === 'up' ? Math.max(W * aspectOf(cp), 2 * mf) : W * aspectOf(cp);
    } else if (cp.placement === 'wall') [W, H] = [p.w, p.h];
    else if (cp.stand === 'lie') [W, H] = [p.w, p.d];
    else {
      // as the standing flat's lets in customPieceDef
      const bh = Math.max(p.h * 0.12, 2 * t + mf, 3 * mf);
      [W, H] = [Math.max(p.w, 4 * mf), Math.max(p.h - bh, 2 * mf)];
    }
  }
  const w = W - 2 * STICKER_INSET, h = H - 2 * STICKER_INSET;
  if (!(w > 0.5 && h > 0.5)) return null;
  if (outline === 'trace') {
    // seen from behind, the outline is the other way round
    const pts = face === 'back' ? cp.trace.pts.map(([u, v]) => [1 - u, v]).reverse() : cp.trace.pts;
    return { w, h, polys: [pts.map(([u, v]) => [u * w, v * h])] };
  }
  const poly = outline === 'oval' ? ellipsePoly(w / 2, h / 2, w / 2, h / 2, 48) : outline === 'arch' ? archPoly(0, 0, w, h) : rectPoly(0, 0, w, h);
  return { w, h, polys: [poly] };
}

// --------------------------------------------------------- builder helpers
/** The pictures in `pool` that some piece in `pieces`, or piece placed in the room (`items`), has a sticker of. */
export function usedImages(pieces = [], pool = {}, items = []) {
  const out = {};
  for (const it of items || []) { // stickers on the catalogue pieces in the room
    for (const s of Object.values(it?.stickers || {})) if (s && typeof s.image === 'string' && Object.hasOwn(pool, s.image)) out[s.image] = pool[s.image];
  }
  for (const cp of pieces) {
    if (typeof cp?.image === 'string' && Object.hasOwn(pool, cp.image)) out[cp.image] = pool[cp.image]; // a cutout's own picture
    for (const s of Object.values(cp?.stickers || {})) {
      if (s && typeof s.image === 'string' && Object.hasOwn(pool, s.image)) out[s.image] = pool[s.image];
    }
  }
  return out;
}

/** A picture's id, from its data URL: the same picture always gets the same id. */
export function imageIdFor(src) {
  // two FNV-1a hashes with different seeds, and the length
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < src.length; i++) {
    const c = src.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000197) >>> 0;
  }
  return `img-${a.toString(36)}${b.toString(36)}${src.length.toString(36)}`;
}

/** A copy of a kit without its pictures (an undo step needn't repeat them). */
export function withoutImages(kit) {
  const rest = { ...kit };
  delete rest.images;
  return rest;
}

/**
 * The faces of a custom piece unfolded flat, as the Stickers tab draws them:
 * { w, h, faces: [{ face, x, y, w, h }] } in the piece's real-world cm, y down.
 * A block unfolds to a cross, a round piece to its unrolled side above its top.
 */
export function customNet(cp) {
  const { w = 0, d = 0, h = 0 } = cp;
  if (cp.shape === 'block') {
    const faces = [
      { face: 'top', x: d, y: 0, w, h: d },
      { face: 'left', x: 0, y: d, w: d, h },
      { face: 'front', x: d, y: d, w, h },
      { face: 'right', x: d + w, y: d, w: d, h },
      { face: 'back', x: 2 * d + w, y: d, w, h },
      { face: 'bottom', x: d, y: d + h, w, h: d },
    ];
    return { w: 2 * (w + d), h: h + 2 * d, faces };
  }
  if (cp.shape === 'round') {
    const ring = ellipsePoly(w / 2, d / 2, w / 2, d / 2, 48);
    const around = ring.reduce((sum, q, i) => { const r = ring[(i + 1) % ring.length]; return sum + Math.hypot(r[0] - q[0], r[1] - q[1]); }, 0);
    return { w: Math.max(around, w), h: h + d, faces: [{ face: 'side', x: 0, y: 0, w: around, h }, { face: 'top', x: 0, y: h, w, h: d }] };
  }
  const [W, H] = cp.shape === 'cutout' ? [w, w * aspectOf(cp)] : cp.placement === 'floor' && cp.stand === 'lie' ? [w, d] : [w, h];
  const faces = customFaces(cp).map((face, i) => ({ face, x: i * W, y: 0, w: W, h: H }));
  return { w: faces.length * W, h: H, faces };
}
