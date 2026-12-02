// Room palettes and how textures are laid onto the 3D model.
//
// A "look" maps material ids to texture specs { id, params, seed }. It comes
// from the room type's palette, overridden by the kit's own choices in
// kit.look.textures (null switches a texture off). The same specs feed
// textureSVG(), so the 3D view shows what would be printed.

import { ROOM_TYPES } from '../templates.js';
import { TEXTURES } from './index.js';
import { isHexColor } from '../materials.js';

const wall = (id, colors, extra = {}) => ({ id, params: { colors, ...extra } });
const floor = wall;

/** Curated wall and floor textures per room type (original colourways). */
export const ROOM_PALETTES = {
  'reading-nook': { wall: wall('wallpaper-sprig', ['#efe2cc', '#7f9a6c', '#c97a62']), floor: floor('wood-planks', ['#9c6c42', '#a97a4e', '#8e6039', '#a3714a']) },
  bedroom: { wall: wall('wallpaper-sprig', ['#eadfe6', '#8aa38a', '#d58aa0']), floor: floor('wood-planks', ['#b98f63', '#c49b70', '#ad845a', '#bf956a']) },
  kitchen: { wall: wall('wallpaper-stripes', ['#f1ead8', '#b9cdb4'], { stripeWidth: 3 }), floor: floor('tiles', ['#efe9dd', '#33424a', '#c9c1b3'], { checker: true, tileSize: 20 }) },
  bathroom: { wall: wall('tiles', ['#e6f0f0', '#cfe0e2', '#b9c9cb'], { tileSize: 10 }), floor: floor('tiles', ['#dfe8ea', '#5b7f8a', '#b4c2c4'], { checker: true, tileSize: 15 }) },
  cafe: { wall: wall('brick', ['#a4553d', '#94493a', '#b4654a', '#8a4636', '#d8cfc0']), floor: floor('wood-planks', ['#6e4a2e', '#7a5434', '#654229', '#73502f']) },
  'living-room': { wall: wall('wallpaper-stripes', ['#efe0c8', '#d9b99a'], { stripeWidth: 5 }), floor: floor('wood-planks', ['#a57449', '#b17f52', '#986a42', '#a9784c']) },
  library: { wall: wall('wallpaper-stripes', ['#2f4a3e', '#294236'], { stripeWidth: 4 }), floor: floor('wood-planks', ['#5e3d26', '#6a462c', '#553722', '#62402a']) },
  studio: { wall: wall('wallpaper-sprig', ['#f2ede3', '#8f9fb4', '#e0a35c']), floor: floor('wood-planks', ['#c8a57a', '#d2b085', '#bd9a70', '#cba87d']) },
  // room types from T1 (#67); colourways as suggested there
  bakery: { wall: wall('tiles', ['#f6efe2', '#f2d9d0', '#e8c9bf'], { tileSize: 8 }), floor: floor('tiles', ['#efe7da', '#8a5a44', '#c9b9a6'], { checker: true, tileSize: 18 }) },
  'music-room': { wall: wall('wallpaper-stripes', ['#e9e2f0', '#c9bcd8'], { stripeWidth: 4 }), floor: floor('wood-planks', ['#7b5436', '#86603e', '#6f4b30', '#80593a']) },
  default: { wall: wall('wallpaper-stripes', ['#efe3cf', '#d8b9a0']), floor: floor('wood-planks', ['#a5764a', '#b6875a', '#93653d', '#aa7b4c']) },
};

/**
 * The room type a kit was started from: kit.roomType (set by applyRoomType),
 * else matched by name for kits saved before it existed; null for custom rooms.
 */
export function roomTypeOf(kit) {
  if (kit?.roomType && ROOM_TYPES.some((rt) => rt.id === kit.roomType)) return kit.roomType;
  return ROOM_TYPES.find((rt) => rt.kit?.name === kit?.name)?.id ?? null;
}

const seedFor = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 100000;
};

/** Palette textures for the kit's wallpaper and floor materials. */
export function defaultLook(kit) {
  const pal = ROOM_PALETTES[roomTypeOf(kit)] || ROOM_PALETTES.default;
  const look = {};
  const room = kit?.room || {};
  if (room.floor?.enabled && room.floor.material) look[room.floor.material] = { ...pal.floor, seed: seedFor(room.floor.material) };
  if (room.wallpaper?.enabled && room.wallpaper.material) look[room.wallpaper.material] = { ...pal.wall, seed: seedFor(room.wallpaper.material) };
  return look;
}

// ------------------------------------------------------- texture spec input
// A kit's texture choices come from a link, a file or the gallery. Their
// colours go into SVG fills and their sizes set how many shapes are drawn,
// so each value must be one the texture defines, in a sane range.
const TEXTURE_BY_ID = new Map(TEXTURES.map((t) => [t.id, t]));
/** Most colours a texture spec keeps. */
const MAX_COLORS = 16;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * One texture spec checked and cleaned: { spec, problems }. spec is null
 * ("no texture") for null and for anything that isn't a known texture (as the
 * print sheets always skipped a retired one), else a copy holding only { id, params, seed }
 * with params the texture defines: numbers held to half to ten times the
 * default, booleans, and hex colours.
 */
export function checkTextureSpec(spec, at = 'texture') {
  const problems = [];
  const bad = (path, msg) => problems.push(`${[at, path].filter(Boolean).join('.')} ${msg}`);
  if (spec === null) return { spec: null, problems };
  if (!isObj(spec)) { bad('', 'must be a texture { id, params, seed } or null'); return { spec: null, problems }; }
  const t = typeof spec.id === 'string' ? TEXTURE_BY_ID.get(spec.id) : null;
  if (!t) { bad('id', `must be one of ${TEXTURES.map((x) => x.id).join(', ')}`); return { spec: null, problems }; }
  const out = { id: t.id };
  for (const key of Object.keys(spec)) if (!['id', 'params', 'seed'].includes(key)) bad(key, 'is not a texture setting');
  if ('params' in spec) {
    out.params = {};
    if (!isObj(spec.params)) bad('params', 'must be an object');
    else for (const [key, v] of Object.entries(spec.params)) {
      if (!Object.hasOwn(t.params, key)) { bad(`params.${key}`, `is not a setting of ${t.id}`); continue; }
      const d = t.params[key];
      if (typeof d === 'number') {
        const lo = d / 2, hi = d * 10; // shapes grow with 1/size²: half the default is 4× the work (palettes stay inside)
        if (isNum(v) && v >= lo && v <= hi) out.params[key] = v;
        else { bad(`params.${key}`, `must be a number from ${lo} to ${hi}`); out.params[key] = isNum(v) ? Math.min(hi, Math.max(lo, v)) : d; }
      } else if (typeof d === 'boolean') {
        if (typeof v === 'boolean') out.params[key] = v;
        else { bad(`params.${key}`, 'must be true or false'); out.params[key] = d; }
      } else if (Array.isArray(d)) {
        if (Array.isArray(v) && v.length >= d.length && v.length <= MAX_COLORS && v.every(isHexColor)) out.params[key] = [...v];
        else { bad(`params.${key}`, `must be a list of ${d.length} to ${MAX_COLORS} hex colours`); out.params[key] = [...d]; }
      } else if (isHexColor(v)) out.params[key] = v;
      else { bad(`params.${key}`, 'must be a hex colour like "#d9c48a"'); out.params[key] = d; }
    }
  }
  if ('seed' in spec) {
    if (isNum(spec.seed)) out.seed = spec.seed;
    else bad('seed', 'must be a number');
  }
  return { spec: out, problems };
}

/** A texture spec from a kit, cleaned (see checkTextureSpec): null (no texture) for anything that is not one. */
export const cleanTextureSpec = (spec) => checkTextureSpec(spec).spec;

/** The palette look with the kit's own choices (kit.look.textures) applied. */
export function resolveLook(kit) {
  const look = defaultLook(kit);
  const textures = kit?.look?.textures;
  for (const [mat, raw] of Object.entries(isObj(textures) ? textures : {})) {
    const spec = cleanTextureSpec(raw);
    if (spec === null) delete look[mat];
    else look[mat] = { params: {}, seed: seedFor(mat), ...spec };
  }
  return look;
}

/**
 * Which material a 3D face is cut from: the face's own `material` (the
 * compiler names it on every cut part), else, for faces without one,
 * wallpaper for vertical overlays and flooring for upward ones, and null.
 */
export function faceMaterial(face, kit) {
  if (face.material) return face.material;
  if (face.layer !== 1 || face.glow) return null;
  const room = kit?.room || {};
  if (face.n[2] > 0.5) return room.floor?.enabled ? room.floor.material : null;
  if (Math.abs(face.n[2]) < 0.5) return room.wallpaper?.enabled ? room.wallpaper.material : null;
  return null;
}

// ------------------------------------------------------ raw material finishes
const PRINTABLE = new Set(TEXTURES.filter((t) => t.kind !== 'material').map((t) => t.id));
const FINISH_BY_MATERIAL = { chip2: 'chipboard', chip15: 'chipboard', bass16: 'wood-grain', bass08: 'wood-grain', card110: 'card-fibre', card65: 'card-fibre', paper: 'card-fibre', acetate: 'clear-sheet', felt: 'felt' };
const FINISH_BY_KIND = { board: 'wood-grain', card: 'card-fibre', fabric: 'felt' };

function shadeHex(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k + (k > 1 ? (255 - v) * (k - 1) : 0)))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/**
 * How an unprinted part cut from `mat` looks: its raw board, card or felt,
 * in the material's own colour, on a small repeating tile (`tile`, mm).
 */
export function materialFinish(mat) {
  const name = String(mat?.name || '');
  const id = FINISH_BY_MATERIAL[mat?.id]
    || (/acetate|clear|acrylic|perspex/i.test(name) ? 'clear-sheet' : /chip|grey ?board|mount ?board/i.test(name) && mat?.kind === 'board' ? 'chipboard' : FINISH_BY_KIND[mat?.kind])
    || 'card-fibre';
  const color = /^#[0-9a-f]{6}$/i.test(mat?.color || '') ? mat.color : '#d9cfc1';
  const def = TEXTURES.find((t) => t.id === id);
  return { id, params: { colors: [color, shadeHex(color, 0.82), shadeHex(color, 1.12)] }, seed: seedFor(String(mat?.id ?? id)), tile: def.tile };
}

/**
 * The texture a 3D face wears: the printed pattern when its material is
 * printed (the same spec the print-then-cut sheet uses), else the raw
 * material finish. Null only for LED glows, which stay plain light.
 */
export function faceTexture(face, kit, look = resolveLook(kit)) {
  if (face.glow) return null;
  // a bought rod (dowel, wire, brass tube) in its own colour, not the piece's sheet
  if (face.hardware != null) return materialFinish({ id: `rod-${face.color}`, kind: 'board', color: face.color });
  // a card piece printed in a pattern (item.pattern)
  if (face.printLook && PRINTABLE.has(face.printLook.id)) return face.printLook;
  const id = faceMaterial(face, kit);
  // printed: wallpaper and floor covering (faces from older compiles: the overlay layer)
  const printed = face.print || (!face.material && face.layer === 1);
  if (printed && id && look[id] && PRINTABLE.has(look[id].id)) return look[id];
  const mat = kit?.materials?.find((m) => m.id === id);
  // painted after cutting (trim): the material's finish in the paint's colour
  if (mat && face.paint) return materialFinish({ ...mat, color: face.color });
  return materialFinish(mat || { id: `face-${face.color}`, kind: face.thickness > 0 ? 'board' : 'card', color: face.color });
}

const normalize = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

/**
 * Texture axes for a face, in world mm: wallpaper hangs upright (y runs down
 * the wall), floors lie along the room's x/y. uv(p) gives sheet mm, measured
 * from the world origin so patterns line up across neighbouring faces.
 */
export function textureFrame(face) {
  const n = normalize(face.n);
  let X, Y;
  if (Math.abs(n[2]) < 0.5) {
    Y = [0, 0, -1];
    X = normalize([-n[1], n[0], 0]); // horizontal, in the wall
  } else {
    X = [1, 0, 0];
    Y = n[2] > 0 ? [0, 1, 0] : [0, -1, 0];
  }
  const uv = (p) => [p[0] * X[0] + p[1] * X[1] + p[2] * X[2], p[0] * Y[0] + p[1] * Y[1] + p[2] * Y[2]];
  return { X, Y, uv };
}

// ------------------------------------------------------------ texture picker
const SURFACE_TEXTURES = TEXTURES.filter((t) => t.kind === 'wall' || t.kind === 'floor');

/**
 * Rows for the texture picker: one per textured surface the kit has, with the
 * palette texture's name and the textures that can go there.
 */
export function textureChoices(kit) {
  const pal = ROOM_PALETTES[roomTypeOf(kit)] || ROOM_PALETTES.default;
  const room = kit?.room || {};
  const name = (id) => TEXTURES.find((t) => t.id === id)?.name || id;
  const options = SURFACE_TEXTURES.map((t) => ({ id: t.id, name: t.name }));
  const rows = [];
  if (room.wallpaper?.enabled && room.wallpaper.material) rows.push({ role: 'wall', label: 'Wallpaper', material: room.wallpaper.material, paletteName: name(pal.wall.id), options });
  if (room.floor?.enabled && room.floor.material) rows.push({ role: 'floor', label: 'Floor', material: room.floor.material, paletteName: name(pal.floor.id), options });
  return rows;
}

/** The picker value for a material: '' = room palette, 'none' = off, else a texture id. */
export function textureChoice(kit, material) {
  const t = kit?.look?.textures;
  if (!t || !(material in t)) return '';
  return t[material] == null ? 'none' : t[material].id;
}

/** A copy of the kit with the picker value applied (empty overrides are removed). */
export function setTextureChoice(kit, material, value) {
  if (value && value !== 'none' && !PRINTABLE.has(value)) throw new Error(`Unknown texture "${value}"`);
  const textures = { ...(kit.look?.textures || {}) };
  if (!value) delete textures[material];
  else textures[material] = value === 'none' ? null : { id: value };
  const next = { ...kit };
  const look = { ...(kit.look || {}), textures };
  if (!Object.keys(textures).length) delete look.textures;
  if (Object.keys(look).length) next.look = look;
  else delete next.look;
  return next;
}
