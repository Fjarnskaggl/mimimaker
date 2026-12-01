// Custom pieces: the ones a person makes in the piece builder. A custom piece
// is a small record kept in the kit (kit.customPieces) — its shape, outline,
// where it sits, its size and the pictures on its faces — and customPieceDef()
// turns it into ordinary declarative piece data (README.md in this folder),
// so it is loaded, compiled, cut and checked exactly like a catalogue piece.
//
// Pictures live in kit.images as { src: data URL, w, h } (pixels), keyed by an
// id such as "img-3f9a…". A sticker names a picture and how it fills its face.

/** What the builder can make. */
export const CUSTOM_SHAPES = ['flat', 'block', 'round'];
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

const DEFAULT_SIZE = {
  block: { w: 40, d: 30, h: 25 },
  round: { w: 20, d: 20, h: 25 },
  'flat-wall': { w: 40, h: 30 },
  'flat-up': { w: 30, d: 10, h: 40 },
  'flat-lie': { w: 60, d: 40 },
};
const sizeKey = (cp) => (cp.shape === 'flat' ? `flat-${cp.placement === 'wall' ? 'wall' : cp.stand}` : cp.shape);
/** The size settings (cm) a custom piece has: w, d, h, or fewer for a flat. */
export const customSizeKeys = (cp) => Object.keys(DEFAULT_SIZE[sizeKey(cp)]);

function randomId() {
  try { return [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10); } catch { return Math.random().toString(36).slice(2, 12); }
}

/** A new custom piece of the given shape, with sensible defaults. */
export function newCustomPiece(shape = 'block', opts = {}) {
  const cp = {
    id: opts.id ?? `custom-${randomId()}`,
    label: opts.label ?? ({ flat: 'My sign', block: 'My box', round: 'My tin' }[shape] || 'My piece'),
    shape: CUSTOM_SHAPES.includes(shape) ? shape : 'block',
    placement: shape === 'round' ? 'floor' : opts.placement === 'wall' ? 'wall' : opts.placement === 'floor' ? 'floor' : shape === 'flat' ? 'wall' : 'floor',
    mat: opts.mat === 'card' || opts.mat === 'board' ? opts.mat : shape === 'flat' ? 'card' : 'board',
    stickers: {},
  };
  if (cp.shape === 'flat') {
    cp.outline = OUTLINES.includes(opts.outline) ? opts.outline : 'rect';
    if (cp.placement === 'floor') cp.stand = STANDS.includes(opts.stand) ? opts.stand : 'up';
  }
  for (const [k, v] of Object.entries(DEFAULT_SIZE[sizeKey(cp)])) cp[k] = isNum(opts[k]) ? clamp(opts[k], ...SIZE_RANGE) : v;
  return cp;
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
    def.size = ['w', 0, 'h'];
    def.components = [{ kind: 'flat', name, wall: true, surface: true, polys: [outlineShape(cp.outline, 'w', 'h')] }];
  } else if (cp.stand === 'lie') {
    def.size = ['w', 'd', 0];
    def.components = [{ kind: 'flat', name, plane: { floor: { z: 0.05 } }, surface: true, polys: [outlineShape(cp.outline, 'w', 'd')] }];
  } else {
    // stood up in a little base box: a tab under the panel drops through a
    // slot in the base's top and rests on its bottom
    def.size = ['w', 'd', 'h'];
    def.let = {
      slot: 'max(1.5, t + 0.3)', W: 'max(w, 4 * mf)', B: 'max(d, slot + 2 * (mf + t) + 1)',
      bh: 'max(h * 0.12, 2 * t + mf, 3 * mf)', H: 'max(h - bh, 2 * mf)', sh: 'bh - t',
      tw: 'min(W / 2, max(2 * mf, W * 0.4))', Ra: 'min(H, W / 2)',
    };
    def.components = [
      { kind: 'box', name: 'Base', size: ['W', 'B', 'bh'], faces: 'all', holes: { top: [{ rect: ['(W - tw) / 2 - 0.2', '(B - slot) / 2', 'tw + 0.4', 'slot'] }] } },
      { kind: 'flat', name, plane: { upright: { y: '(B - t) / 2', z: 't' } }, polys: [standingOutline(cp.outline)] },
    ];
  }
  if (cp.shape === 'flat' && cp.placement === 'wall') def.note = 'Glue it flat to the wall with a glue stick.';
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
    const c = newCustomPiece(cp.shape, { ...cp, label: label || 'My piece', w: undefined, d: undefined, h: undefined });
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
  const across = image.w / (sticker.w / 25.4), down = image.h / (sticker.h / 25.4);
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
    outline = cp.outline;
    if (cp.placement === 'wall') [W, H] = [p.w, p.h];
    else if (cp.stand === 'lie') [W, H] = [p.w, p.d];
    else {
      // as the standing flat's lets in customPieceDef
      const bh = Math.max(p.h * 0.12, 2 * t + mf, 3 * mf);
      [W, H] = [Math.max(p.w, 4 * mf), Math.max(p.h - bh, 2 * mf)];
    }
  }
  const w = W - 2 * STICKER_INSET, h = H - 2 * STICKER_INSET;
  if (!(w > 0.5 && h > 0.5)) return null;
  const poly = outline === 'oval' ? ellipsePoly(w / 2, h / 2, w / 2, h / 2, 48) : outline === 'arch' ? archPoly(0, 0, w, h) : rectPoly(0, 0, w, h);
  return { w, h, polys: [poly] };
}

// --------------------------------------------------------- builder helpers
/** The pictures in `pool` that some piece in `pieces` has a sticker of. */
export function usedImages(pieces = [], pool = {}) {
  const out = {};
  for (const cp of pieces) {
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
  const [W, H] = cp.placement === 'floor' && cp.stand === 'lie' ? [w, d] : [w, h];
  const faces = customFaces(cp).map((face, i) => ({ face, x: i * W, y: 0, w: W, h: H }));
  return { w: faces.length * W, h: H, faces };
}
