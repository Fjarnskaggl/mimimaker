// Compile a kit description into numbered parts, cut sheets, 3D preview
// faces, assembly steps and warnings.

import { buildBox, faceFrame, autoFingerWidth, minJointFeature, FACE_NAMES } from './box.js';
import { foldNet, tabbedRect } from './fold.js';
import { CATALOG, itemSize, defaultKit, syncCustomPieces } from './catalog.js';
import { cleanCustomPieces, cleanImages, cleanItemStickers, customFaces, stickerShape } from './pieces/custom.js';
import { faceSticker } from './stickerface.js';
import { TOOL_NAMES, effectiveSheet, machineFor, materialProblems, SCALES, DEFAULT_SCALE, DEFAULT_MATERIALS, MACHINES, cleanOverrides, withMaterialDefaults } from './materials.js';
import { packBestCached, SHEET_MARGIN } from './nest.js';
import { partLabel } from './labels.js';
import { codeParts, hashNames } from './codes.js';
import { planLighting, cleanLighting, LED_COLORS, POWER_KINDS, MAX_LEDS } from './lighting.js';
import { checkTextureSpec } from './textures/look.js';
import { archPoly, ellipsePoly, rectPoly, bbox, translatePolys, narrowestStrip, shapeKey } from './geometry.js';
// T2 shells
import { prepareShell, compileShell, compileRoof, shellLighting, shellRoom } from './shells/kit.js';
import { SHELLS } from './shells/index.js';
import { buildBase } from './lighting/base.js';
import { HARDWARE_COLORS, hardwareName } from './hardware.js';
import { fanRotor, turntableDisc, MOTION } from './lighting/motion.js';
import { SHADE, shadeKind, shadeNet, shadeFaces } from './lighting/shade.js';
import { MIN_SHELF_OPENING } from './pieces/shapes.js';
import { PAINTS } from './pieces/paints.js';
import { PATTERN_TEXTURES } from './textures/index.js';
import { prismStrip, prismFaces, STRIP_LEAST } from './prism.js';

/** Material left under a door so the wall panel stays in one piece (mm). */
const DOOR_SILL = 0.8;
/** Gap between overlays (wallpaper, flooring) and the walls (mm). */
const OVERLAY_MARGIN = 0.5;

// ------------------------------------------------------------- trim colour
// What a window or door shows behind it in the 3D view (the light stage),
// and how strongly a frame should stand out against it (contrast ratio).
const OPENING_LIGHT = '#e9d6b2', TRIM_CONTRAST = 1.8, TRIM_PAINT = '#6b4f36';
const hexLum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const hexContrast = (a, b) => { const [x, y] = [hexLum(a), hexLum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mixHex = (a, b, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;
/** The trim's colour, or a darker shade of it when it would vanish against the light through its opening. */
export function trimShade(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) return color;
  for (let k = 0; k <= 1.0001; k += 0.05) {
    const c = k ? mixHex(color, TRIM_PAINT, k) : color;
    if (hexContrast(c, OPENING_LIGHT) >= TRIM_CONTRAST) return c;
  }
  return TRIM_PAINT;
}

const ROOM_FACE_NAMES = { bottom: 'Floor', top: 'Ceiling', back: 'Back wall', left: 'Left wall', right: 'Right wall', front: 'Front' };
const WALLS = ['back', 'left', 'right'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
};
const onPlane = (pl) => ([u, v]) => v3.add(pl.o, v3.add(v3.mul(pl.U, u), v3.mul(pl.V, v)));

/**
 * Where a floor piece's flat lies: on its plane, its thickness behind it —
 * except a flat cut from a material of its own (a paper cloth, a felt
 * cushion), which lies on the plane with its thickness in front, so it sits
 * on the part under it rather than sinking into it.
 */
function flatPlane(c, fmat) {
  if (!c.material || c.surface || c.wall || !c.plane) return c.plane;
  return { ...c.plane, o: v3.add(c.plane.o, v3.mul(c.plane.n, fmat.thickness)) };
}

/** A piece component's solid as [lo, hi] in the piece's frame (null for rods and wall-hung flats). */
function componentBounds(c, mat) {
  const at = c.at || [0, 0, 0];
  if (c.kind === 'box') return [at, v3.add(at, c.size)];
  if (c.kind === 'prism') {
    const b = bbox([c.outline]);
    return [v3.add(at, [b.x0, b.y0, 0]), v3.add(at, [b.x1, b.y1, Math.max(c.h, mat.kind === 'board' ? Math.max(1, Math.round(c.h / mat.thickness)) * mat.thickness : 0)])];
  }
  if (c.kind === 'rod' || c.wall || !c.plane || !c.polys?.length) return null;
  const th = c.surface ? 0 : mat.thickness;
  const pl = flatPlane(c, mat);
  const pts = c.polys[0].map(onPlane(pl)).flatMap((q) => [q, v3.add(q, v3.mul(pl.n, -th))]).map((q) => v3.add(q, at));
  return [[0, 1, 2].map((i) => Math.min(...pts.map((q) => q[i]))), [0, 1, 2].map((i) => Math.max(...pts.map((q) => q[i])))];
}

/** Narrowest strip (mm) of each part shape seen, keyed by its outline: recompiles reuse it. */
const STRIP_CACHE = new Map();

/**
 * A strip this little (mm) under the cutter's smallest feature is still
 * cut cleanly: curves drawn as short chords come out a hair under the width
 * they were made at (a 1.5 mm arched frame measures 1.4992 mm).
 */
export const STRIP_TOL = 0.01;

/** A laminated stack this much (mm) thicker than its space is taken up by glue and squeeze. */
const STACK_TOL = 0.35;

/** Do the boxes [lo, hi] overlap with some volume? */
const boxesMeet = ([a0, a1], [b0, b1]) => [0, 1, 2].every((i) => Math.min(a1[i], b1[i]) - Math.max(a0[i], b0[i]) > 1e-6);

function rotZ(rot, w, d) {
  switch (rot) {
    case 90: return { p: ([x, y, z]) => [d - y, x, z], n: ([x, y, z]) => [-y, x, z], fw: d, fd: w };
    case 180: return { p: ([x, y, z]) => [w - x, d - y, z], n: ([x, y, z]) => [-x, -y, z], fw: w, fd: d };
    case 270: return { p: ([x, y, z]) => [y, w - x, z], n: ([x, y, z]) => [y, -x, z], fw: d, fd: w };
    default: return { p: (q) => q, n: (q) => q, fw: w, fd: d };
  }
}

const fmtIds = (ids) => ids.map((i) => `#${i}`).join(', ');

// ------------------------------------------------------------ kit input
// A kit can come from anyone (a share link, an opened file, a gallery kit),
// and its values end up in SVG and HTML and decide how much work a compile
// does. One cleaning pass (cleanKitInput) both fixes and reports them, so
// sanitizeKit and kitInputProblems can't disagree. It only touches values that
// are present and wrong: missing ones keep their usual defaults, and a kit the
// app saved comes back unchanged.
export const KIT_WALLS = ['back', 'left', 'right'];
const badWall = (w) => !KIT_WALLS.includes(w);
// A piece type that is a name every object has (toString, __proto__) rather
// than a catalogue piece. Unknown names are left alone: the compiler skips them.
const inheritedType = (t) => typeof t !== 'string' || (t in CATALOG && !Object.hasOwn(CATALOG, t));
/** Most pieces a kit keeps: more is no room anyone builds, and each one is compiled. */
export const MAX_ITEMS = 500;
/** Most openings a kit keeps: each one is cut through a wall and every route avoids it. */
export const MAX_OPENINGS = 200;
/**
 * Why the kit can't take another piece or light (`what`: 'piece' | 'light' | 'opening'),
 * or null. The app asks before it adds or duplicates one, so it never makes a
 * kit the cleaner would cut when undo, redo or a reload passes through it.
 */
export function kitFull(kit, what) {
  const [n, max, noun] = what === 'light' ? [kit.lighting?.leds?.length ?? 0, MAX_LEDS, 'lights']
    : what === 'opening' ? [kit.openings?.length ?? 0, MAX_OPENINGS, 'openings']
    : [kit.items?.length ?? 0, MAX_ITEMS, 'pieces'];
  return n >= max ? `A kit holds up to ${max} ${noun}. Remove one to add another.` : null;
}
export const OPENING_KINDS = ['window', 'arch', 'round', 'door', 'archdoor'];
const ROTATIONS = [0, 90, 180, 270];
// the inspector's ranges
const ROOM_RANGE = [20, 1000]; // cm
// A book-nook shell sets the room from its shelf gap (at 1:87 that is tens of
// metres) and the compiler recomputes it, so a shelled room only has to be
// positive numbers; the gap is what's held to a range, the one its fields use.
/** Shelf gap a shell takes, each way (mm): the sidebar's gap fields use it too. */
export const SHELL_GAP_RANGE = [20, 2000];
export const DEFAULT_GAP = { w: 115, h: 240, d: 200 }; // a standard book nook (Rolife's are about 11 × 20 × 22–24 cm), see roomsizes.js
const CLEARANCE_RANGE = [0, 10]; // mm
const OPENING_RANGE = [5, 1000]; // cm
const FINGER_RANGE = [0, 30]; // mm, 0 = automatic
const TAB_RANGE = [1, 15]; // mm
/** A piece's x, y, pos and elev (cm): wider than any room (a 2 m shelf gap at 1:87 is 174 m), but never Infinity in the plan. */
const PLACE_RANGE = [-20000, 20000];
const MAX_CURRENCY = 4; // characters, as the Make step's currency field

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clampTo = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const inRange = (v, [lo, hi]) => isNum(v) && v >= lo && v <= hi;

/**
 * In a shelled kit, where openings and lights may sit (cm): { width, depth,
 * height } as [lo, hi]. That is the room the shell computes from its gap and
 * scale (shellRoom, as syncShellRoom does) with a margin, so one that runs a
 * little off keeps its place and its "doesn't fit" warning. null without a
 * shell. The shell cuts the openings into its walls and sizes its roof to the lights.
 */
export function shellPlaces(kit) {
  const spec = kit?.shell;
  if (!isObj(spec) || !Object.hasOwn(SHELLS, spec.type) || !isObj(spec.gap)) return null;
  const scale = SCALES.includes(kit.scale) ? kit.scale : DEFAULT_SCALE;
  const mats = (Array.isArray(kit.materials) ? kit.materials : []).filter((m) => isObj(m) && typeof m.id === 'string').map(withMaterialDefaults);
  const gap = Object.fromEntries(['w', 'h', 'd'].map((k) => [k, inRange(spec.gap[k], SHELL_GAP_RANGE) ? spec.gap[k] : DEFAULT_GAP[k]]));
  let room = null;
  try {
    room = shellRoom({ ...kit, scale, shell: { ...spec, gap }, materials: mats.length ? mats : DEFAULT_MATERIALS, room: { ...defaultKit().room, ...(isObj(kit.room) ? kit.room : {}) } })?.room;
  } catch { /* no board to cut it from: the gap bounds it */ }
  // never past the gap itself, whatever the shell's params say
  const side = (k, g) => { const most = (gap[g] * scale) / 10, v = room?.[k]; return isNum(v) && v > 0 ? Math.min(v, most) : most; };
  // a room's own bound (ROOM_RANGE) still holds, so turning a shell on never moves what the room had,
  // but never more than the widest gap in model mm (1000 cm at 1:6 is 1.7 m)
  const floor = Math.min(ROOM_RANGE[1], (SHELL_GAP_RANGE[1] * scale) / 10);
  const span = (v) => { const m = Math.round(v * 0.1 + 2); return [-m, Math.max(floor, Math.round(v) + m)]; };
  return { width: span(side('width', 'w')), depth: span(side('depth', 'd')), height: span(side('height', 'h')) };
}

function cleanKitInput(kit) {
  const problems = [];
  const bad = (path, msg) => problems.push(`${path} ${msg}`);
  const out = { ...kit };
  const base = defaultKit();
  // a present number held to a range: not a number -> fallback, else clamped
  const ranged = (obj, key, range, fallback, path, what) => {
    if (!(key in obj) || inRange(obj[key], range)) return;
    bad(path, `must be ${what} from ${range[0]} to ${range[1]}`);
    obj[key] = isNum(obj[key]) ? clampTo(obj[key], range) : fallback;
  };
  const bool = (obj, key, path) => {
    if (key in obj && typeof obj[key] !== 'boolean') { bad(path, 'must be true or false'); obj[key] = !!obj[key]; }
  };

  // ---------------------------------------------------------------- top level
  if ('name' in out && typeof out.name !== 'string') { bad('name', 'must be text'); out.name = 'My room'; }
  if ('scale' in out && !SCALES.includes(out.scale)) { bad('scale', `must be one of ${SCALES.join(', ')}`); out.scale = DEFAULT_SCALE; }
  ranged(out, 'fingerWidth', FINGER_RANGE, 0, 'fingerWidth', 'a number of mm');
  ranged(out, 'tabWidth', TAB_RANGE, 5, 'tabWidth', 'a number of mm');
  // own machine names only: 'constructor' and '__proto__' are on every object
  if ('machine' in out && !(typeof out.machine === 'string' && Object.hasOwn(MACHINES, out.machine))) { bad('machine', `must be one of ${Object.keys(MACHINES).join(', ')}`); out.machine = base.machine; }
  if ('machineOverrides' in out) {
    const kept = cleanOverrides(out.machineOverrides);
    if (!isObj(out.machineOverrides)) bad('machineOverrides', 'must be an object');
    else for (const k of Object.keys(out.machineOverrides)) if (!Object.hasOwn(kept, k)) bad(`machineOverrides.${k}`, 'must be a known machine with its edits');
    out.machineOverrides = kept;
  }
  if ('currency' in out && !(typeof out.currency === 'string' && out.currency.length <= MAX_CURRENCY)) { bad('currency', `must be text up to ${MAX_CURRENCY} characters`); delete out.currency; }

  if ('stickerPaper' in out && !['a4', 'letter'].includes(out.stickerPaper)) { bad('stickerPaper', 'must be a4 or letter'); out.stickerPaper = 'a4'; }
  // ------------------------------------------- custom pieces and their pictures
  // (before the pieces placed in the room, whose settings are checked against them)
  if ('images' in out || 'customPieces' in out) {
    out.images = cleanImages(out.images, bad);
    out.customPieces = cleanCustomPieces(out.customPieces, out.images, bad);
    syncCustomPieces(out.customPieces, { prune: false });
  }

  // ---------------------------------------------------------------- materials
  if (Array.isArray(out.materials)) {
    out.materials = out.materials.filter((m, i) => {
      if (isObj(m) && typeof m.id === 'string' && m.id) return true;
      bad(`materials[${i}].id`, 'must be a material id');
      return false;
    }).map((m, i) => {
      materialProblems(m).forEach((p) => { const [field] = p.split(' '); problems.push(`materials[${i}].${field}: ${p}`); });
      if (!('name' in m) || typeof m.name === 'string') return m;
      bad(`materials[${i}].name`, 'must be text');
      return { ...m, name: DEFAULT_MATERIALS.find((d) => d.id === m.id)?.name || `Material ${i + 1}` };
    });
  }

  // -------------------------------------------------------------------- shell
  if (isObj(out.shell) && Object.hasOwn(SHELLS, out.shell.type)) {
    const sh = out.shell = { ...out.shell };
    // what the room held before the shell went on, kept to give it back
    // exactly when the shell goes off: cleaned like the kit's own pieces,
    // openings and lights, since a link or file can carry anything here
    if ('contentsBefore' in sh) {
      const cb = sh.contentsBefore;
      if (!isObj(cb)) { bad('shell.contentsBefore', 'must be an object'); delete sh.contentsBefore; delete sh.contentsFitted; } else {
        const inner = {};
        if ('items' in cb) inner.items = cb.items;
        if ('openings' in cb) inner.openings = cb.openings;
        if ('leds' in cb || 'power' in cb) inner.lighting = { ...('leds' in cb ? { leds: cb.leds } : {}), ...('power' in cb ? { power: cb.power } : {}) };
        const r = cleanKitInput(inner);
        for (const msg of r.problems) problems.push(`shell.contentsBefore.${msg}`);
        sh.contentsBefore = {
          ...('items' in cb ? { items: r.kit.items } : {}),
          ...('openings' in cb ? { openings: r.kit.openings } : {}),
          ...('leds' in cb ? { leds: r.kit.lighting?.leds } : {}),
          ...('power' in cb ? { power: r.kit.lighting?.power } : {}),
        };
      }
    }
    if ('contentsFitted' in sh && typeof sh.contentsFitted !== 'string') { bad('shell.contentsFitted', 'must be text'); delete sh.contentsFitted; }
    if (!isObj(sh.gap)) { bad('shell.gap', 'must be { w, h, d }'); sh.gap = { ...DEFAULT_GAP }; } else {
      sh.gap = { ...sh.gap };
      for (const k of ['w', 'h', 'd']) ranged(sh.gap, k, SHELL_GAP_RANGE, DEFAULT_GAP[k], `shell.gap.${k}`, 'a number of mm');
    }
    ranged(sh, 'clearance', CLEARANCE_RANGE, 2, 'shell.clearance', 'a number of mm');
  }

  // --------------------------------------------------------------------- room
  if ('room' in out) {
    if (!isObj(out.room)) { bad('room', 'must be an object'); out.room = structuredClone(base.room); } else {
      const r = out.room = { ...out.room };
      const shelled = isObj(out.shell) && Object.hasOwn(SHELLS, out.shell.type);
      for (const k of ['width', 'depth', 'height']) {
        if (!shelled) ranged(r, k, ROOM_RANGE, base.room[k], `room.${k}`, 'a number of cm');
        else if (k in r && !(isNum(r[k]) && r[k] > 0)) { bad(`room.${k}`, 'must be a positive number of cm'); r[k] = base.room[k]; }
      }
      bool(r, 'ceiling', 'room.ceiling');
      for (const k of ['material', 'trimMaterial']) if (k in r && typeof r[k] !== 'string') { bad(`room.${k}`, 'must be a material id'); r[k] = base.room[k]; }
      for (const k of ['wallpaper', 'floor']) {
        if (!(k in r)) continue;
        if (!isObj(r[k])) { bad(`room.${k}`, 'must be { enabled, material }'); r[k] = { enabled: false, material: base.room[k]?.material }; continue; }
        const o = r[k] = { ...r[k] };
        bool(o, 'enabled', `room.${k}.enabled`);
        if ('material' in o && typeof o.material !== 'string') { bad(`room.${k}.material`, 'must be a material id'); o.material = base.room[k]?.material; }
      }
    }
  }
  const room = isObj(out.room) ? out.room : base.room;
  const places = shellPlaces(out);
  const wallLength = (wall) => (isNum(room.width) && isNum(room.depth) ? (wall === 'back' ? room.width : room.depth) : 100);

  // ----------------------------------------------------------------- openings
  if ('openings' in out && !Array.isArray(out.openings)) { bad('openings', 'must be a list'); out.openings = []; }
  if (Array.isArray(out.openings)) {
    if (out.openings.length > MAX_OPENINGS) bad('openings', `has ${out.openings.length} openings; only the first ${MAX_OPENINGS} are kept`);
    out.openings = out.openings.slice(0, MAX_OPENINGS).map((o, i) => {
      if (!isObj(o) || badWall(o.wall)) { bad(`openings[${i}].wall`, `must be one of ${KIT_WALLS.join(', ')}`); return null; }
      const c = { ...o };
      const at = (k) => `openings[${i}].${k}`;
      if ('kind' in c && !OPENING_KINDS.includes(c.kind)) { bad(at('kind'), `must be one of ${OPENING_KINDS.join(', ')}`); c.kind = 'window'; }
      const door = c.kind === 'door' || c.kind === 'archdoor';
      // as addOpening() in app.js: in the middle of the wall, a window 90 cm up
      const fallback = { pos: Math.round(wallLength(c.wall) / 2), sill: door ? 0 : 90, width: door ? 80 : 60, height: door ? 200 : 90 };
      // the app always writes all four when it adds an opening; one without them
      // (a hand-made or hostile kit) gets the same defaults instead of NaN
      for (const k of ['pos', 'sill', 'width', 'height']) if (!(k in c)) c[k] = fallback[k];
      // along the wall and up it: no further than the longest wall a room has
      // (the inspector lets one sit past a smaller wall, and the compile warns),
      // or in a shelled kit a little past the shell's own walls
      const most = (k) => (!places ? ROOM_RANGE[1] : k === 'sill' ? places.height[1] : places[c.wall === 'back' ? 'width' : 'depth'][1]);
      for (const k of ['pos', 'sill']) ranged(c, k, [0, most(k)], Math.min(fallback[k], most(k)), at(k), 'a number of cm');
      for (const k of ['width', 'height']) ranged(c, k, OPENING_RANGE, fallback[k], at(k), 'a number of cm');
      bool(c, 'trim', at('trim'));
      return c;
    }).filter(Boolean);
  }

  // -------------------------------------------------------------------- items
  if ('items' in out && !Array.isArray(out.items)) { bad('items', 'must be a list'); out.items = []; }
  if (Array.isArray(out.items)) {
    if (out.items.length > MAX_ITEMS) bad('items', `has ${out.items.length} pieces; only the first ${MAX_ITEMS} are kept`);
    out.items = out.items.slice(0, MAX_ITEMS).map((it, i) => {
      const at = (k) => `items[${i}].${k}`;
      if (!isObj(it) || inheritedType(it.type)) { bad(at('type'), 'must be the name of a catalogue piece'); return null; }
      if (it.wall != null && badWall(it.wall)) { bad(at('wall'), `must be one of ${KIT_WALLS.join(', ')}`); return null; }
      const c = { ...it };
      if ('material' in c && typeof c.material !== 'string') { bad(at('material'), 'must be a material id'); delete c.material; }
      if ('name' in c && typeof c.name !== 'string') { bad(at('name'), 'must be text'); delete c.name; }
      for (const k of ['x', 'y', 'pos', 'elev']) if (k in c && !isNum(c[k])) { bad(at(k), 'must be a number of cm'); delete c[k]; } else ranged(c, k, PLACE_RANGE, 0, at(k), 'a number of cm');
      if ('rot' in c && !ROTATIONS.includes(c.rot)) { bad(at('rot'), `must be one of ${ROTATIONS.join(', ')}`); c.rot = 0; }
      if ('params' in c) {
        if (!isObj(c.params)) { bad(at('params'), 'must be an object'); delete c.params; } else {
          const def = Object.hasOwn(CATALOG, c.type) ? CATALOG[c.type] : null;
          if (def) c.params = cleanParams(c.params, def, (k, msg) => bad(at(`params.${k}`), msg));
        }
      }
      if ('pattern' in c && !PATTERN_TEXTURES.includes(c.pattern)) { bad(at('pattern'), `must be one of ${PATTERN_TEXTURES.join(', ')}`); delete c.pattern; }
      if ('stickers' in c) {
        c.stickers = cleanItemStickers(c.stickers, isObj(out.images) ? out.images : {}, (k, msg) => bad(at(k), msg));
        if (!Object.keys(c.stickers).length) delete c.stickers;
      }
      return c;
    }).filter(Boolean);
  }

  // ----------------------------------------------------------------- lighting
  if ('lighting' in out) {
    const res = cleanLighting(out.lighting, 'lighting', places);
    out.lighting = res.lighting;
    problems.push(...res.problems);
  }

  // --------------------------------------------------------- textures (look)
  if ('look' in out) {
    if (!isObj(out.look)) { bad('look', 'must be an object'); delete out.look; } else if ('textures' in out.look) {
      const look = out.look = { ...out.look };
      if (!isObj(look.textures)) { bad('look.textures', 'must be an object'); delete look.textures; } else {
        const textures = {};
        for (const [mat, raw] of Object.entries(look.textures)) {
          const res = checkTextureSpec(raw, `look.textures.${mat}`);
          problems.push(...res.problems);
          textures[mat] = res.spec;
        }
        look.textures = textures;
      }
    }
  }
  return { kit: out, problems };
}

/** A piece's params with each one the piece defines held to its range or options; unknown keys dropped. */
function cleanParams(params, def, bad) {
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    const p = def.params.find((q) => q.key === k);
    if (!p) { bad(k, `is not a setting of ${def.label}`); continue; }
    if (p.type === 'select') {
      if (p.options.includes(v)) out[k] = v;
      else { bad(k, `must be one of ${p.options.join(', ')}`); out[k] = def.defaults[k]; }
      continue;
    }
    const range = [p.min ?? -Infinity, p.max ?? Infinity];
    if (inRange(v, range)) out[k] = v;
    else { bad(k, `must be a number from ${range[0]} to ${range[1]}`); out[k] = isNum(v) ? clampTo(v, range) : def.defaults[k]; }
  }
  return out;
}

/** Every value in `kit` that isn't safe to use, as `path: what's wrong` messages. */
export function kitInputProblems(kit) {
  if (!isObj(kit)) return ['kit must be an object'];
  return cleanKitInput(kit).problems;
}

/** A copy of `kit` with every value that isn't safe to use fixed or dropped
 * (see cleanKitInput). Material colours and sizes are cleaned by withMaterialDefaults(). */
export function sanitizeKit(kit) {
  return cleanKitInput(kit).kit;
}


export function compileKit(kit) {
  syncCustomPieces(kit.customPieces || [], { prune: false }); // the pieces made in the piece builder, for this kit
  const warnings = [];
  const warn = (msg, level = 'warn') => warnings.push({ level, msg });
  const mats = new Map(kit.materials.map((m) => [m.id, m]));
  const machine = machineFor(kit); // T3: the preset plus the kit's bed size / kerf edits
  const s = 10 / kit.scale; // real cm → model mm
  const tabWidth = kit.tabWidth || 5;
  const fingerWidth = kit.fingerWidth || 0;
  const parts = [], groups = [], faces3d = [];
  const stickers = []; // pictures printed as stickers for custom pieces' faces (see pieces/custom.js)
  const prints = []; // things only printed, never cut on the machine (book spines): on the print sheet, coded by codeParts
  const stickerFaces = []; // by item: the faces of a catalogue piece a sticker can go on, [{ key, label }]
  let faceParts = {}; // the cut part on each named face of the component being compiled
  const hardware = []; // bought round stock (dowels, wire, tube) that pieces stand on: not cut, in the bill
  let currentItem = null; // index of the item whose 3D faces are being added
  let nextId = 1;

  // a part cut from a material of its own (paper handles, a felt cushion) the
  // kit doesn't have: the nearest the kit has, card for paper, said once
  const missingPartMats = new Set();
  const partMat = (c, mat) => {
    if (!c.material) return mat;
    if (mats.has(c.material)) return mats.get(c.material);
    const want = DEFAULT_MATERIALS.find((m) => m.id === c.material)?.kind;
    const alt = (want && kit.materials.find((m) => m.kind === want)) || mat;
    if (!missingPartMats.has(c.material)) {
      missingPartMats.add(c.material);
      warn(`Some parts are cut from ${DEFAULT_MATERIALS.find((m) => m.id === c.material)?.name || c.material}, which this kit doesn't have, so they use ${alt.name}. Add it in Materials to cut them from it.`, 'info');
    }
    return alt;
  };
  const getMat = (id, ctx) => {
    if (mats.has(id)) return mats.get(id);
    warn(`${ctx}: unknown material "${id}" — using ${kit.materials[0].name}.`);
    return kit.materials[0];
  };
  const fitsSheet = (mat, w, h) => {
    const [sw, sh] = effectiveSheet(mat, machine).map((v) => v - 2 * SHEET_MARGIN);
    return (w <= sw && h <= sh) || (h <= sw && w <= sh);
  };
  const newGroup = (title, mat, extra = {}) => {
    const g = { title, material: mat?.name, steps: [], parts: [], ...extra };
    groups.push(g);
    return g;
  };
  // folds: those of the scores it is folded on (a net's edges, glue tabs); the rest only mark drawers, doors and the like
  const addPart = (group, name, mat, polys, scores = [], folds = null) => {
    const bb = bbox(polys);
    const move = (seg) => seg.map(([x, y]) => [x - bb.x0, y - bb.y0]);
    const part = {
      id: nextId++, name, group: group.title, material: mat.id,
      polys: translatePolys(polys, -bb.x0, -bb.y0),
      scores: scores.map(move),
      w: bb.w, h: bb.h,
    };
    if (folds?.length) part.folds = folds.map(move);
    part.label = partLabel(part); // { fits: false } when even the smallest number runs off the part
    parts.push(part);
    group.parts.push(part.id);
    return part.id;
  };
  const add3d = (layer, polys2d, plane, xf, color, opts = {}) => {
    const map = onPlane(plane);
    faces3d.push({
      layer, color, opacity: opts.opacity ?? 1, cull: opts.cull ?? false, glow: !!opts.glow, item: currentItem,
      thickness: opts.thickness, // mm of material behind the face (solid parts only; WebGL viewer)
      ...(opts.material ? { material: opts.material } : {}), // the material it is cut from: picks its texture (T6)
      ...(opts.print ? { print: true } : {}), // wallpaper / floor covering: wears the printed pattern
      polys: polys2d.map((poly) => poly.map((p) => xf.p(map(p)))), n: xf.n(plane.n),
      ...(opts.led != null ? { led: opts.led } : {}), // a light's glow: its index in kit.lighting.leds (click to select)
      ...(opts.part != null ? { part: opts.part } : {}), // the cut part this face shows, where the compiler knows it
      ...(opts.paint ? { paint: true } : {}), // painted after cutting: shows its own colour, not the material's
      ...(opts.face ? { face: opts.face } : {}), // the face of its component it shows (front, top, side…): stickers find their faces by it
      ...(opts.backFace ? { backFace: opts.backFace } : {}), // and the one on the back of its board (a laminated stack's far side)
      ...scores3d(map, xf, plane, opts),
    });
  };
  // Score lines (drawer and door gaps, keys, cushion splits) as 3D polylines
  // on the face: `scores` lie in its plane (the side n points to),
  // `backScores` on the far side of its board, `thickness` behind it.
  const scores3d = (map, xf, plane, opts) => {
    const out = {};
    const behind = (q, d) => [q[0] - plane.n[0] * d, q[1] - plane.n[1] * d, q[2] - plane.n[2] * d];
    if (opts.scores?.length) out.scores = opts.scores.map((line) => line.map((p) => xf.p(map(p))));
    if (opts.backScores?.length) out.backScores = opts.backScores.map((line) => line.map((p) => xf.p(behind(map(p), opts.thickness || 0))));
    return out;
  };
  // Joint tabs never go narrower than the machine cuts cleanly in that material.
  const cutterName = (mat) => (machine.family === 'laser' ? 'the laser' : `the ${TOOL_NAMES[mat.tool] || 'blade'}`);
  const raised = new Set();
  const jointWidth = (mat) => {
    const min = minJointFeature(machine, mat);
    if (fingerWidth > 0 && fingerWidth < min && !raised.has(mat.id)) {
      raised.add(mat.id);
      warn(`Finger width ${fingerWidth} mm is narrower than ${cutterName(mat)} cuts cleanly in ${mat.name}, so its joints use ${min} mm. Set the finger width to at least ${min} mm.`);
    }
    return Math.max(fingerWidth > 0 ? fingerWidth : autoFingerWidth(mat.thickness), min);
  };
  const checkFingers = (minFinger, mat, what) => {
    const min = minJointFeature(machine, mat);
    if (minFinger < min - 1e-9) {
      warn(`${what}: finger joints are only ${minFinger.toFixed(1)} mm wide — ${cutterName(mat)} is cleaner above ${min} mm. Make it bigger, raise the finger width, or use thinner board.`);
    }
  };

  // ---------------------------------------------------------------- room box
  // >>> T2 shells: kit.shell swaps the room box for a book-nook shell; its
  // interior becomes the effective room (see src/shells/kit.js).
  const shellPrep = prepareShell(kit, warn);
  if (shellPrep) kit = shellPrep.kit;
  let shell = null;
  // <<< T2 shells
  const rm = getMat(kit.room.material, 'Room');
  // a room box always has a top: its ceiling, or a gable roof (cut from board) it is open up to
  const openToRoof = kit.room.ceiling === false && kit.room.roof?.type === 'gable' && rm.kind === 'board' && !shellPrep;
  const room = { ...kit.room, ceiling: !openToRoof };
  /**
   * The top (model mm) of the floor piece a shaded floor light stands on: the
   * highest one under the bulb whose top is no more than a shade's height
   * below it. A table lamp's height is in real cm but its shade is real mm, so
   * at another scale the shade would float over the table or sink into it.
   */
  const tableUnder = (led, z) => {
    let best;
    for (const it of kit.items || []) {
      const def = CATALOG[it.type];
      if (def?.placement !== 'floor' || !Number.isFinite(it.x) || !Number.isFinite(it.y)) continue;
      const [w, d, h] = itemSize(it.type, { ...def.defaults, ...(it.params || {}) });
      const turned = Math.round(((Number(it.rot) || 0) % 180 + 180) % 180) === 90;
      const [fw, fd] = turned ? [d, w] : [w, d];
      if (!(led.x > it.x && led.x < it.x + fw && led.y > it.y && led.y < it.y + fd)) continue;
      const top = t + h * s;
      if (top <= z + 1e-6 && top >= z - SHADE.H && !(best >= top)) best = top;
    }
    return best;
  };
  const t = rm.thickness;
  const Wi = room.width * s, Di = room.depth * s, Hi = room.height * s;
  const W = Wi + 2 * t, D = Di + t, H = Hi + t + (room.ceiling ? t : 0);
  const roomFaces = ['bottom', 'back', 'left', 'right', ...(room.ceiling ? ['top'] : [])];
  const wallInfo = { back: { u0: t, len: Wi }, left: { u0: 0, len: Di }, right: { u0: 0, len: Di } };
  const worldXf = { p: (q) => q, n: (q) => q };

  const openings = [];
  const glueSills = new Set(); // part ids whose thin strip is a deliberate sill glued along a joint
  const misfitWalls = new Set(); // walls with an opening that runs off them (already warned about)
  const holes = { back: [], left: [], right: [] };
  (kit.openings || []).forEach((o) => {
    const wi = wallInfo[o.wall];
    if (!wi) return;
    const w = o.width * s, h = o.height * s;
    const door = o.kind === 'door' || o.kind === 'archdoor';
    const y = t + (door ? DOOR_SILL : o.sill * s);
    const x = wi.u0 + o.pos * s - w / 2;
    const poly = o.kind === 'round' ? ellipsePoly(x + w / 2, y + h / 2, w / 2, h / 2, 48)
      : o.kind === 'arch' || o.kind === 'archdoor' ? archPoly(x, y, w, h)
      : rectPoly(x, y, w, h);
    if (x < wi.u0 + 1 || x + w > wi.u0 + wi.len - 1 || y + h > t + Hi - 1) {
      warn(`${cap(o.wall)} wall ${o.kind} doesn't fit inside the wall — adjust its position or size.`);
      misfitWalls.add(o.wall);
    }
    holes[o.wall].push(poly);
    openings.push({ ...o, x, y, w, h, poly, door });
  });

  // LED wire holes go through the structure (and the overlays below)
  const shellLit = shellLighting(shellPrep, { t }); // T2 shells: LEDs the shell places itself, and its back-wall windows (#16)
  const baseMat = rm.kind === 'board' ? rm : (kit.materials || []).find((m) => m.kind === 'board'); // [T5] a hidden base is cut from board
  const lighting = planLighting(kit.lighting, { s, t, W, D, H, Wi, Di, Hi, ceiling: room.ceiling, wallInfo, openings, baseT: baseMat?.thickness,
    shellLights: shellLit.lights, shellObstacles: shellLit.obstacles });
  for (const [f, list] of Object.entries(lighting.holes)) (holes[f] ||= []).push(...list);
  for (const w of lighting.warnings) typeof w === 'string' ? warn(w) : warn(w.msg, w.level);

  // >>> T2 shells
  const roomGroup = shellPrep ? null : newGroup('Room box', rm);
  if (shellPrep) {
    shell = compileShell(shellPrep, { t, fingerWidth: jointWidth(rm), minFeature: minJointFeature(machine, rm), cutter: cutterName(rm), holes, getMat, newGroup, addPart, add3d, addRod, warn, xf: worldXf });
  } else if (rm.kind === 'board') { // <<< T2 shells
    const res = buildBox({ W, D, H, t, faces: roomFaces, holes, fingerWidth: jointWidth(rm), minFeature: minJointFeature(machine, rm) });
    checkFingers(res.minFinger, rm, 'Room box');
    for (const p of res.panels) {
      addPart(roomGroup, ROOM_FACE_NAMES[p.face], rm, [p.outline, ...p.holes]);
      add3d(0, [p.outline, ...p.holes], faceFrame(p.face, W, D, H, t, 'inner'), worldXf, rm.color, { thickness: t, material: rm.id });
    }
    roomGroup.steps.push(
      `Dry-fit the walls into the floor (${fmtIds(roomGroup.parts)}). The tabs only go together one way — the floor${room.ceiling ? ' and ceiling' : ''} own the corners.`,
      'Glue one joint at a time with PVA or wood glue, checking the corners with a square (a book corner works). Let it set for 30 minutes.',
    );
  } else {
    const net = foldNet({ W, D, H, faces: roomFaces, tabWidth, separate: true, holes });
    for (const piece of net.pieces) {
      addPart(roomGroup, ROOM_FACE_NAMES[piece.faces[0]], rm, piece.polys, piece.scores);
    }
    for (const f of roomFaces) {
      const [a, b] = f === 'bottom' || f === 'top' ? [W, D] : f === 'back' ? [W, H] : [D, H];
      add3d(0, [rectPoly(0, 0, a, b), ...(holes[f] || [])], faceFrame(f, W, D, H, 0, 'inner'), worldXf, rm.color, { thickness: t, material: rm.id });
    }
    roomGroup.steps.push(
      `Fold each glue tab on ${fmtIds(roomGroup.parts)} along its score line and glue the walls to the floor and to each other, tabs on the inside.`,
    );
    if (rm.thickness < 0.7) warn(`The room box is cut from ${rm.name}; laminate two layers or back it with foam board so it stands up.`, 'info');
  }
  // >>> T2 roofs: kit.room.roof = { type: 'gable', pitch } puts a bevel-free gable roof on the box
  const roof = shellPrep ? null : compileRoof(room, { W, D, H, t, fingerWidth: jointWidth(rm), rm, newGroup, addPart, add3d, warn, xf: worldXf });
  // <<< T2 roofs

  // ------------------------------------------------------------ trim pieces
  const trimOpenings = openings.filter((o) => o.trim);
  if (trimOpenings.length) {
    const tm = getMat(room.trimMaterial, 'Trim');
    const g = newGroup('Window & door trim', tm);
    const shade = trimShade(tm.color); // a frame as pale as the light through its opening disappears: it's painted darker
    for (const o of trimOpenings) {
      const b = Math.max(1.5, Math.min(o.w, o.h) * 0.08);
      let polys;
      if (o.door) {
        const arched = o.kind === 'archdoor';
        const top = o.y + o.h;
        const outer = archPoly(o.x - b, t, o.w + 2 * b, top - t + b, arched ? o.w / 2 + b : 0);
        const inner = archPoly(o.x, t, o.w, top - t, arched ? o.w / 2 : 0);
        polys = [[outer[1], ...outer.slice(2), outer[0], inner[0], ...inner.slice(2).reverse(), inner[1]]];
      } else if (o.kind === 'round') {
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        polys = [ellipsePoly(cx, cy, o.w / 2 + b, o.h / 2 + b, 48), o.poly];
      } else if (o.kind === 'arch') {
        polys = [archPoly(o.x - b, o.y - b, o.w + 2 * b, o.h + 2 * b), o.poly];
      } else {
        const mb = Math.max(0.8, minJointFeature(machine, tm), b * 0.45); // glazing bars the cutter can make
        const pw = (o.w - mb) / 2, ph = (o.h - mb) / 2;
        polys = [rectPoly(o.x - b, o.y - b, o.w + 2 * b, o.h + 2 * b),
          rectPoly(o.x, o.y, pw, ph), rectPoly(o.x + pw + mb, o.y, pw, ph),
          rectPoly(o.x, o.y + ph + mb, pw, ph), rectPoly(o.x + pw + mb, o.y + ph + mb, pw, ph)];
      }
      const id = addPart(g, `${cap(o.wall)} ${o.door ? 'door frame' : 'window frame'}`, tm, polys);
      const fr = faceFrame(o.wall, W, D, H, t + 0.3, 'inner');
      add3d(1.5, polys, fr, worldXf, shade, { material: tm.id, part: id, ...(shade !== tm.color ? { paint: true } : {}) });
      g.steps.push(`Glue ${o.door ? 'door' : 'window'} frame #${id} around the ${o.wall} wall opening on the inside face.`);
    }
    if (trimOpenings.some((o) => !o.door)) g.steps.push('Optional: glue clear acetate behind window frames for glass.');
    if (shade !== tm.color) g.steps.splice(0, 0, `Before gluing, colour the frames a few shades darker than ${tm.name} (paint, wood stain or a marker, ${shade} in the 3D view) so they stand out round the light of the openings.`);
  }

  // ------------------------------------------------- wallpaper and flooring
  if (room.wallpaper?.enabled) {
    const wm = getMat(room.wallpaper.material, 'Wallpaper');
    const g = newGroup('Wallpaper', wm);
    const m = OVERLAY_MARGIN;
    const vTop = (room.ceiling ? H - t : H) - m;
    for (const wall of WALLS) {
      const u0 = wall === 'back' ? t + m : 0;
      const u1 = wall === 'back' ? W - t - m : D - t - m;
      const v0 = t + m;
      const rw = u1 - u0, rh = vTop - v0;
      const mine = openings.filter((o) => o.wall === wall);
      const outline = [[0, 0]];
      for (const o of mine.filter((q) => q.door).sort((a, b) => a.x - b.x)) {
        const dx = Math.max(0.5, Math.min(o.x - u0, rw - o.w - 0.5));
        const pts = archPoly(dx, 0, o.w, o.y + o.h - v0, o.kind === 'archdoor' ? o.w / 2 : 0);
        outline.push(pts[0], ...pts.slice(2).reverse(), pts[1]);
      }
      outline.push([rw, 0], [rw, rh], [0, rh]);
      const windowHoles = [...mine.filter((o) => !o.door).map((o) => o.poly), ...(lighting.holes[wall] || [])]
        .map((poly) => poly.map(([x, y]) => [x - u0, y - v0]));
      const polys = [outline, ...windowHoles];
      addPart(g, `${cap(wall)} wallpaper`, wm, polys);
      parts.at(-1).print = true; // T3 prints the wallpaper pattern on it
      const fr = faceFrame(wall, W, D, H, t + 0.15, 'inner');
      add3d(1, polys, { ...fr, o: v3.add(fr.o, v3.add(v3.mul(fr.U, u0), v3.mul(fr.V, v0))) }, worldXf, wm.color, { material: wm.id, print: true });
    }
    // the gable under a roof (seen from the room unless a ceiling hides it), papered on from the back wall's top
    if (roof && !room.ceiling) {
      const cosP = Math.cos((roof.pitch * Math.PI) / 180);
      const rise = (x) => roof.under(x) - m / cosP - m; // above the wallpaper's top edge, a margin under the roof
      const x0 = t + m, x1 = W - t - m, mid = W / 2;
      // up each side wall as far as the roof leaves room, else from where the slope meets the paper's edge
      const side = (x, toward) => {
        if (rise(x) > 0.5) return [[x, rise(x)]];
        const k = (rise(mid) - rise(x)) / Math.abs(mid - x); // rise per mm toward the middle
        return [[x + toward * (-rise(x) / k), 0]];
      };
      const left = side(x0, 1), right = side(x1, -1);
      const poly = [[left.at(-1)[1] > 0 ? x0 : left[0][0], 0], [right[0][1] > 0 ? x1 : right[0][0], 0], ...(right[0][1] > 0 ? right : []), [mid, rise(mid)], ...(left[0][1] > 0 ? left : [])]
        .map(([x, z]) => [x - x0, z]);
      if (rise(mid) > 2) {
        const id = addPart(g, 'Gable wallpaper', wm, [poly]);
        parts.at(-1).print = true;
        const fr = faceFrame('back', W, D, H, t + 0.15, 'inner');
        add3d(1, [poly], { ...fr, o: v3.add(fr.o, v3.add(v3.mul(fr.U, x0), v3.mul(fr.V, vTop))) }, worldXf, wm.color, { material: wm.id, print: true, part: id });
      }
    }
    g.steps.push(`Glue wallpaper ${fmtIds(g.parts)} to the inside of each wall with a glue stick or spray adhesive before adding furniture. Line the cut-outs up with the window and door openings.`);
  }
  if (room.floor?.enabled) {
    const fm = getMat(room.floor.material, 'Flooring');
    const g = newGroup('Flooring', fm);
    const m = OVERLAY_MARGIN;
    const poly = rectPoly(0, 0, Wi - 2 * m, Di - m);
    const ledHoles = (lighting.holes.bottom || []).map((h) => h.map(([x, y]) => [x - t - m, y]));
    addPart(g, 'Floor covering', fm, [poly, ...ledHoles]);
    parts.at(-1).print = true; // T3 prints the floor pattern on it
    add3d(1, [poly, ...ledHoles], { o: [t + m, 0, t + 0.1], U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, 1] }, worldXf, fm.color, { material: fm.id, print: true });
    g.steps.push(`Glue floor covering #${g.parts[0]} onto the floor. Tip: score faint lines across it every few mm for floorboards.`);
  }

  // ----------------------------------------------------------------- lights
  let shadeJob = null; // card shades (led.shade) and the Lighting group they're cut in
  const raisedLeds = []; // floor lights up a lamp's stem or on a table: { bulb, hex, own (its own card shade) }
  if (lighting.enabled && lighting.leds.length) {
    const effectFaces = new Map(); // fan rotor / turntable part name -> its 3D face
    const shades = []; // lights with a card shade (led.shade): cut and drawn once the Lighting group exists
    for (const led of lighting.leds) {
      const ledIndex = led.src; // index in kit.lighting.leds, for click-to-select
      if (led.inside) continue; // T2 shells: a shell's own LEDs already glow where they sit (#16)
      const fr = faceFrame(led.face, W, D, H, t + 0.6, 'inner');
      // >>> [T5] motion and sound: a fan rotor or turntable shows where it turns; no glow
      if (led.load?.device) {
        const size = led.size;
        const shape = led.effect === 'fan' ? fanRotor(led.u, led.v, size) : led.effect === 'turntable' ? turntableDisc(led.u, led.v, size) : null;
        if (shape && !led.misplaced) effectFaces.set(`${led.label} ${led.effect === 'fan' ? 'fan blades' : 'turntable'}`, faces3d.length);
        if (shape && !led.misplaced) add3d(1.7, shape, faceFrame(led.face, W, D, H, t + (led.effect === 'fan' ? 4 : 1), 'inner'), worldXf, '#b8a990', { material: (mats.get(room.trimMaterial) || kit.materials[0]).id }); // cut from trim, as in lighting.parts
        continue;
      }
      // <<< [T5]
      const hex = LED_COLORS[led.color]?.hex || LED_COLORS.warm.hex;
      const kind = shadeKind(led);
      const surface = v3.add(faceFrame(led.face, W, D, H, t, 'inner').o, v3.add(v3.mul(fr.U, led.u), v3.mul(fr.V, led.v))); // the LED hole, on the room's inside
      if (led.face === 'bottom' && (led.lift > 0 || kind)) {
        // raised off the floor (up a lamp's stem, on a table): its glow is at
        // the bulb, level, and it lights the lamp's shade (litFaces below)
        const bulb = [surface[0], surface[1], t + Math.max(led.lift, kind ? SHADE.bulb : 0)];
        const plane = { o: bulb, U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, 1] };
        add3d(1.7, [ellipsePoly(0, 0, 4, 4, 24)], plane, worldXf, hex, { opacity: 0.28, glow: true, led: ledIndex });
        add3d(1.8, [ellipsePoly(0, 0, 1.6, 1.6, 16)], plane, worldXf, hex, { glow: true, led: ledIndex });
        raisedLeds.push({ bulb, hex, own: !!kind });
        if (kind) shades.push({ led, kind, hex, at: bulb, n: [0, 0, 1], floorZ: t, standOn: tableUnder(kit.lighting.leds[led.src] || {}, bulb[2]) });
        continue;
      }
      // under a shade the glow is a wash on the wall or ceiling round it
      const r = kind ? 9 : 7;
      add3d(1.7, [ellipsePoly(led.u, led.v, r, r, 24)], fr, worldXf, hex, { opacity: 0.28, glow: true, led: ledIndex });
      add3d(1.8, [ellipsePoly(led.u, led.v, 2, 2, 16)], fr, worldXf, hex, { glow: true, led: ledIndex });
      if (kind) shades.push({ led, kind, hex, at: surface, n: fr.n });
    }
    const powerName = POWER_KINDS[lighting.power.kind] || POWER_KINDS.battery;
    const lightGroup = newGroup('Lighting', null, { // [T5] kept in a variable for the cable cover
      steps: [
        `You need ${lighting.leds.length} pre-wired 3 V micro LEDs (fairy-light or "grain of wheat" style, with built-in resistors) and a ${powerName.toLowerCase()}. The LED map lists the minimum lead length for each.`,
        lighting.leds.some((l) => l.inside) // T2 shells: the shell's own LEDs leave through its back-wall holes (#16)
          ? 'The shell already has small wire holes in its back wall. Fix each LED where the map shows it and run its wires along its dashed line inside the shell (in an alley: down the cavity to the floor channel) and out through its hole; LEDs in the same cavity share one. A dab of tacky glue holds each bulb, and a dot of glue holds the wire along a shelf or floor edge.'
          : `The ${lighting.holeDiameter.toFixed(1)} mm wire holes are already cut. Poke each LED's wires through its hole from the inside before gluing in furniture; a dab of hot glue or tacky glue holds the bulb.`,
        lighting.power.mount === 'base' // [T5] hidden base
          ? 'Run each wire along its route on the outside of the room, down to the hidden base, and hold it down with thin tape or tiny staples. The Hidden base steps put in the battery box and switch.'
          : lighting.power.mount === 'flush'
          ? `Fit the power box behind the ${lighting.power.face} wall so its switch shows through the cut-out, then run each wire along its route on the outside and hold it down with thin tape or tiny staples.`
          : `Glue the power box to the outside of the ${lighting.power.face} wall where the map shows it, then run each wire along its route on the outside and hold it down with thin tape or tiny staples.`,
        ...(lighting.power.mount === 'base' ? [] : ['Wire all LEDs in parallel: twist every LED\'s + lead to the power box + lead (red) and every − to − (black), then insulate with heat-shrink or tape. Test before closing up.']),
        ...(lighting.parts?.length ? [] : ['Optional: glue a cardstock panel over the back of the room to hide the wiring.']), // [T5] the cable cover replaces this
      ],
      parts: [],
    });
    if (shades.length) shadeJob = { shades, group: lightGroup }; // cut after the furniture, so no other part's number moves
    // [T5] cable cover and motor mounts: cut, and drawn on the outside of their wall
    const stackT = {}; // thickness already stacked on the outside of each face
    const placed = (lighting.parts || []).filter((p) => p.place).sort((a, b) => a.place.layer - b.place.layer);
    const lightMats = new Map((lighting.parts || []).map((p) => [p, getMat(p.material || (p.role === 'frame' || p.role === 'mount' ? room.material : room.trimMaterial), 'Lighting')]));
    const lightMat = (p) => lightMats.get(p);
    const layerAt = new Map();
    for (const p of placed) {
      const key = `${p.place.face}/${p.place.layer}`;
      if (!layerAt.has(key)) { layerAt.set(key, stackT[p.place.face] || 0); stackT[p.place.face] = (stackT[p.place.face] || 0) + lightMat(p).thickness; }
    }
    for (const p of lighting.parts || []) {
      const lm = lightMat(p);
      const pid = addPart(lightGroup, p.name, lm, p.polys);
      if (effectFaces.has(p.name)) faces3d[effectFaces.get(p.name)].part = pid;
      if (!p.place) continue;
      const fr = faceFrame(p.place.face, W, D, H); // a book-nook shell's box is the room's W, D, H (a gable roof sits above)
      const off = layerAt.get(`${p.place.face}/${p.place.layer}`) + lm.thickness;
      const plane = { ...fr, o: v3.add(v3.add(fr.o, v3.mul(fr.n, off)), v3.add(v3.mul(fr.U, p.place.u), v3.mul(fr.V, p.place.v))) };
      add3d(0.5, p.polys, plane, worldXf, lm.color, { thickness: lm.thickness, material: lm.id, part: pid });
      // the motor's own shaft: from the motor on the mount, through the shaft hole, into the rotor
      if (p.shaft) {
        const at = (s) => v3.add(v3.add(fr.o, v3.mul(fr.n, s)), v3.add(v3.mul(fr.U, p.shaft.u), v3.mul(fr.V, p.shaft.v)));
        prism(at(off), at(-(t + p.shaft.into + 0.5)), MOTION.shaft, '#9aa0a6', { material: lm.id, part: pid, shaft: true });
      }
    }
    lightGroup.steps.push(...(lighting.steps || [])); // [T5] cable cover
    // >>> [T5] hidden base under the room: battery hatch, wire hole and switch mount
    if (lighting.power.base) {
      const L = lighting.power.base;
      const bm = baseMat;
      if (!bm) {
        warn('The hidden base is cut from board, and this kit has no board material — add one in Materials.', 'error');
      } else {
        const b = buildBase(L, { fingerWidth: jointWidth(bm), minFeature: minJointFeature(machine, bm) });
        checkFingers(b.minFinger, bm, 'Hidden base');
        const bg = newGroup('Hidden base', bm);
        const under = { p: ([x, y, z]) => [x, y, z - L.H], n: (q) => q };
        const ids = { base: [], stops: [], hatch: [], mount: [] };
        for (const p of b.panels) {
          const id = addPart(bg, p.name, bm, p.polys);
          ids.base.push(id);
          if (p.face === 'back') glueSills.add(id); // BASE.keepBottom under the hatch, glued to the bottom
          add3d(0, p.polys, faceFrame(p.face, L.W, L.D, L.H, bm.thickness, 'inner'), under, bm.color, { thickness: bm.thickness, material: bm.id, part: id });
        }
        for (const p of b.parts) {
          const id = addPart(bg, p.name, bm, p.polys);
          ids[p.key === 'stop' ? 'stops' : p.key].push(id);
          // the hatch sits in its opening; stops and the switch mount are glued on the inside of their wall
          const face = p.view?.face || (p.key === 'stop' ? 'back' : L.switch.face);
          const fr = faceFrame(face, L.W, L.D, L.H, bm.thickness, 'inner');
          const plane = p.view ? fr : { ...fr, o: v3.add(fr.o, v3.mul(fr.n, bm.thickness)) };
          add3d(0.5, p.polys, plane, under, bm.color, { thickness: bm.thickness, material: bm.id, part: id });
        }
        bg.steps.push(...b.steps.map((st) => st.replace(/\{(\w+)\}/g, (m, k) => (ids[k] ? fmtIds(ids[k]) : m))));
      }
    }
    // <<< [T5] hidden base
  }

  // ---------------------------------------------------- furniture and decor
  const typeCounts = {};
  (kit.items || []).forEach((item, itemIndex) => {
    currentItem = itemIndex;
    const def = CATALOG[item.type];
    if (!def) { warn(`Unknown item type "${item.type}".`); return; }
    const mat = getMat(item.material, def.label);
    const p = {};
    for (const prm of def.params) {
      const v = item.params?.[prm.key] ?? def.defaults[prm.key];
      p[prm.key] = prm.unit === 'cm' ? Number(v) * s : v;
    }
    typeCounts[item.type] = (typeCounts[item.type] || 0) + 1;
    const title = item.name || `${def.label}${typeCounts[item.type] > 1 ? ` ${typeCounts[item.type]}` : ''}`;
    const group = newGroup(title, mat, { note: def.note });
    const [iw, id, ih] = itemSize(item.type, p);

    // placement transform
    let xf, planSize = null;
    let wallPlane = null;
    if (def.placement === 'wall') {
      const wall = WALLS.includes(item.wall) ? item.wall : 'back';
      const wi = wallInfo[wall];
      const u0 = wi.u0 + (item.pos ?? 0) * s - iw / 2;
      const v0 = t + (item.elev ?? 0) * s - ih / 2;
      if (u0 < wi.u0 || u0 + iw > wi.u0 + wi.len || v0 < t || v0 + ih > t + Hi) warn(`${title} hangs off the ${wall} wall.`);
      const fr = faceFrame(wall, W, D, H, t + 0.3, 'inner');
      wallPlane = { ...fr, o: v3.add(fr.o, v3.add(v3.mul(fr.U, u0), v3.mul(fr.V, v0))) };
      // boxes hang with their back (local y = depth) against the wall, front facing into the room
      const base = v3.add(faceFrame(wall, W, D, H, t, 'inner').o, v3.add(v3.mul(fr.U, u0), v3.mul(fr.V, v0)));
      const lin = ([x, y, z]) => v3.add(v3.mul(fr.U, x), v3.add(v3.mul(fr.n, -y), v3.mul(fr.V, z)));
      xf = { p: ([x, y, z]) => v3.add(base, v3.add(lin([x, y - id, z]), [0, 0, 0])), n: lin };
    } else {
      const rot = (((Number(item.rot) || 0) % 360) + 360) % 360;
      const r = rotZ(rot, iw, id);
      planSize = [r.fw, r.fd];
      const ox = t + (item.x ?? 0) * s, oy = D - t - (item.y ?? 0) * s - r.fd, oz = t + (room.floor?.enabled ? 0.25 : 0);
      if ((item.x ?? 0) * s + r.fw > Wi + 0.01 || (item.y ?? 0) * s + r.fd > Di + 0.01 || item.x < 0 || item.y < 0) {
        warn(`${title} sticks out of the room — check its position.`);
      }
      if (ih > Hi) warn(`${title} is taller than the room.`);
      xf = { p: (q) => v3.add(r.p(q), [ox, oy, oz]), n: r.n };
    }

    const firstFace = faces3d.length, firstPart = parts.length, hidden = new Set();
    const paintSteps = [];
    const comps = def.build(p, { t: mat.thickness, mf: minJointFeature(machine, mat), board: mat.kind === 'board' });
    // what a laminated block must not grow into: the piece's other parts,
    // and the floor under a floor piece or the wall behind a wall piece
    const BIG = 1e6;
    const solids = comps.map((c) => componentBounds(c, c.material && mats.has(c.material) ? mats.get(c.material) : mat));
    const ground = def.placement === 'wall' ? [[-BIG, id, -BIG], [BIG, BIG, BIG]] : [[-BIG, -BIG, -BIG], [BIG, BIG, 0]];
    comps.forEach((c, ci) => {
      const at = c.at || [0, 0, 0];
      const cxf = { p: (q) => xf.p(v3.add(q, at)), n: xf.n };
      const others = () => [ground, ...solids.filter((b, k) => b && k !== ci)].map(([lo, hi]) => [v3.sub(lo, at), v3.sub(hi, at)]);
      // the whole piece's box, for a block free on both sides: it keeps the
      // face on the piece's outside (a piano's legs stay flush with its case)
      const known = solids.filter(Boolean);
      others.piece = known.length ? [[0, 1, 2].map((i) => Math.min(...known.map((b) => b[0][i])) - at[i]), [0, 1, 2].map((i) => Math.max(...known.map((b) => b[1][i])) - at[i])] : null;
      const paintFrom = faces3d.length, partsFrom = parts.length;
      faceParts = {};
      if (c.kind === 'rod') addRod(c, mat, group, cxf, title);
      else if (c.kind === 'box') compileBox(c, partMat(c, mat), group, cxf, title, others, { wall: def.placement === 'wall' });
      else if (c.kind === 'prism') compilePrism(c, partMat(c, mat), group, cxf, title);
      else {
        const fmat = partMat(c, mat);
        const plane = c.wall ? wallPlane : flatPlane(c, fmat);
        const pid = addPart(group, c.name, fmat, c.polys, c.scores || []);
        add3d(c.surface ? 1.5 : 2, c.polys, plane, c.wall ? worldXf : cxf, fmat.color, { cull: false, thickness: c.surface ? undefined : fmat.thickness, material: fmat.id, part: pid, scores: c.scores, face: 'front' });
        faceParts = { front: pid, back: pid };
        group.steps.push(`Glue the ${c.name.toLowerCase()} (#${pid}) in place.`);
      }
      c.faceParts = faceParts; // the cut part on each named face (stickers go on them)
      // a bookshelf's bays get a printed row of book spines each, glued against its back
      if (def.tags?.includes('books') && c.kind === 'box' && c.bays?.length) {
        c.bays.forEach((b, k) => {
          const w = b.w - 0.5, h = Math.min(b.h - 0.5, 25 * s); // real books stand about 25 cm tall
          prints.push({ kind: 'spines', item: itemIndex, group: group.title, name: `Book spines, shelf ${k + 1}`, w, h, polys: [[[0, 0], [w, 0], [w, h], [0, h]]], look: { id: 'book-spines', seed: itemIndex * 31 + k + 1 } });
        });
      }
      c.faceRange = [paintFrom, faces3d.length]; // and the 3D faces it drew
      // a laminated block's inside layers never show: not painted, not printed
      const made = parts.slice(partsFrom);
      if (made.length > 2 && made.every((pt) => pt.build?.role === 'layer')) for (const pt of made.slice(1, -1)) hidden.add(pt.id);
      // a painted part shows its paint in 3D, and the steps say to colour it
      if (c.paint !== undefined && c.kind !== 'rod') {
        const paint = Object.hasOwn(PAINTS, c.paint) ? PAINTS[c.paint] : null;
        if (!paint) warn(`${title}: ${c.name} asks for an unknown paint "${c.paint}".`);
        else {
          for (const f of faces3d.slice(paintFrom)) Object.assign(f, { color: paint.hex, paint: true });
          // a laminated block shows only its outside layers
          const layers = made.length > 2 && made.every((pt) => pt.build?.role === 'layer');
          const ids = (layers ? [made[0], made.at(-1)] : made).map((pt) => pt.id);
          for (const pt of made) if (ids.includes(pt.id)) pt.paint = c.paint; // the print sheet prints a picture, a screen or brass instead (export/printsheet.js); a block's inside layers don't show
          const pmat = c.material && mats.has(c.material) ? mats.get(c.material) : mat;
          if (ids.length) paintSteps.push([paint.name, layers ? `the outside layers of ${c.name.toLowerCase()}` : c.name.toLowerCase(), ids, pmat.kind]);
        }
      }
    });
    // a card piece printed in a pattern (item.pattern): its plain card parts go on the print sheet in it
    // (only when the piece itself is card: a pattern left over from before a change to board does nothing)
    if (mat.kind === 'card' && PATTERN_TEXTURES.includes(item.pattern)) {
      const look = { id: item.pattern, seed: itemIndex + 1 };
      const mine = new Set();
      for (const pt of parts.slice(firstPart)) {
        if (pt.paint || hidden.has(pt.id) || mats.get(pt.material)?.kind !== 'card') continue;
        pt.printLook = look;
        mine.add(pt.id);
      }
      for (const f of faces3d.slice(firstFace)) if (mine.has(f.part) && !f.paint) f.printLook = look;
    }
    if (def.custom) addStickers(def, comps, p, mat, group, itemIndex);
    else addItemStickers(item, comps, group, itemIndex);
    if (paintSteps.length) {
      // one line per colour: "Colour book 1 (#3) navy blue, …"
      const byPaint = new Map();
      for (const [name, part, ids] of paintSteps) byPaint.set(name, [...(byPaint.get(name) || []), `${part} (${fmtIds(ids)})`]);
      const list = [...byPaint].map(([name, what]) => `${what.join(', ')} ${name}`);
      const how = paintSteps.every((s) => s[3] === 'card') ? 'cut them from card in that colour, or use paint or a marker' : 'use paint, stain or a marker (or card in that colour for card parts)';
      group.steps.unshift(`Before gluing, colour ${list.join('; ')}: ${how}.`);
    }
    if (def.note) group.steps.push(def.note);
    // thick board can need more room than the plan's size (parts no thinner
    // than the cutter makes): say so, so the plan leaves space round it
    if (def.placement !== 'wall' && planSize) {
      const pts = faces3d.slice(firstFace).filter((f) => !f.glow).flatMap((f) => f.polys.flat().flatMap((q) => [q, v3.add(q, v3.mul(f.n, -(f.thickness || 0)))]));
      const span = (i) => Math.max(...pts.map((q) => q[i])) - Math.min(...pts.map((q) => q[i]));
      if (pts.length && (span(0) > planSize[0] + 0.5 || span(1) > planSize[1] + 0.5)) {
        warn(`${title} comes out ${span(0).toFixed(0)} × ${span(1).toFixed(0)} mm in ${mat.name}, bigger than its ${planSize[0].toFixed(0)} × ${planSize[1].toFixed(0)} mm plan size, so its parts aren't too thin to cut. Leave room round it.`, 'info');
      }
    }
  });

  // an 8-sided round bar from a to b (world mm), diameter d: rods, motor shafts
  function prism(a, b, d, color, props) {
    const axis = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const k = v3.mul(axis, 1 / Math.hypot(...axis));
    const ref = Math.abs(k[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const u0 = cr(k, ref), lu = Math.hypot(...u0);
    const u = v3.mul(u0, 1 / lu), w = cr(k, u);
    const r = d / 2, n = 8;
    const ring = (o) => Array.from({ length: n }, (_, i) => {
      const ang = (2 * Math.PI * (i + 0.5)) / n;
      return v3.add(o, v3.add(v3.mul(u, r * Math.cos(ang)), v3.mul(w, r * Math.sin(ang))));
    });
    const lo = ring(a), hi = ring(b);
    const face = (poly, nrm) => faces3d.push({ layer: 2, color, opacity: 1, cull: false, glow: false, item: currentItem, thickness: 0, polys: [poly], n: nrm, ...props });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ang = (2 * Math.PI * (i + 1)) / n;
      face([lo[i], lo[j], hi[j], hi[i]], v3.add(v3.mul(u, Math.cos(ang)), v3.mul(w, Math.sin(ang))));
    }
    face([...lo].reverse(), v3.mul(k, -1));
    face(hi, k);
  }

  // A custom piece's stickers (see pieces/custom.js): one per face that has a
  // picture, numbered across the kit, sized to its face and tied to the cut
  // part it goes on. Parts that are flat take theirs before gluing; the side
  // of a laminated stack (no one part) takes its sticker once it is glued.
  function addStickers(def, comps, p, mat, group, itemIndex) {
    const cp = def.custom;
    const comp = cp.shape === 'flat' || cp.shape === 'cutout' ? comps.find((c) => c.kind === 'flat') : comps[0];
    if (!comp?.faceParts) return;
    const flat = [], after = [];
    for (const face of customFaces(cp)) {
      const s = cp.stickers?.[face];
      if (!s || !kit.images || !Object.hasOwn(kit.images, s.image)) continue;
      const shape = stickerShape(cp, face, p, { t: mat.thickness, mf: minJointFeature(machine, mat) });
      if (!shape) { warn(`${group.title}: the ${face} is too small for a sticker at this size.`, 'info'); continue; }
      const id = `S${stickers.length + 1}`;
      const part = comp.faceParts[face] ?? null;
      stickers.push({ id, item: itemIndex, piece: cp.id, group: group.title, face, image: s.image, fit: s.fit, zoom: s.zoom ?? 1, x: s.x ?? 0.5, y: s.y ?? 0.5, ...(s.crop ? { crop: s.crop } : {}), ...shape, part });
      const [from, to] = comp.faceRange || [0, 0];
      for (let k = from; k < to; k++) {
        if (faces3d[k].face === face) faces3d[k].sticker = id;
        if (faces3d[k].backFace === face) faces3d[k].backSticker = id;
      }
      // a round piece cut as stacked board layers has no side faces: its layers' edges are the side
      let tagged = false;
      for (let k = from; k < to; k++) tagged ||= faces3d[k].face === face;
      if (face === 'side' && !tagged) for (let k = from; k < to; k++) faces3d[k].sideSticker = id;
      const where = face === 'side' ? 'side' : face;
      (part != null ? flat : after).push(part != null ? `${id} (${where}) on #${part}` : `${id} on the ${where}`);
    }
    if (flat.length) group.steps.unshift(`Stick on the stickers while the parts are flat: ${flat.join('; ')}. Peel each one and line it up with its part's edges; the joints close over them.`);
    if (after.length) group.steps.push(`Once it is glued, stick ${after.join(' and ')}.`);
  }

  // A catalogue piece's stickers (item.stickers, by "<part>:<face>"): each the
  // size and outline of the face it is on (stickerface.js). Its faces are
  // listed in stickerFaces for the inspector, whether or not they have one.
  function addItemStickers(item, comps, group, itemIndex) {
    const FACE_ORDER = ['front', 'top', 'left', 'right', 'back', 'bottom', 'side'];
    const faces = new Map(), labels = new Set();
    comps.forEach((c, ci) => {
      const [from, to] = c.faceRange || [0, 0];
      const byFace = new Map();
      for (let k = from; k < to; k++) {
        const f = faces3d[k];
        if (f.face) byFace.set(f.face, [...(byFace.get(f.face) || []), { f, n: f.n, polys: f.polys, back: false }]);
        if (f.backFace) byFace.set(f.backFace, [...(byFace.get(f.backFace) || []), { f, n: f.n.map((x) => -x), polys: f.polys, back: true }]);
      }
      for (const face of [...byFace.keys()].sort((a, b) => (FACE_ORDER.indexOf(a) + 99) % 99 - (FACE_ORDER.indexOf(b) + 99) % 99)) {
        const list = byFace.get(face);
        const shape = faceSticker(list);
        if (!shape) continue;
        let label = comps.length === 1 ? cap(face) : `${c.name || `Part ${ci + 1}`} · ${face}`;
        for (let n = 2; labels.has(label); n++) label = `${comps.length === 1 ? cap(face) : `${c.name || `Part ${ci + 1}`} · ${face}`} ${n}`;
        labels.add(label);
        faces.set(`${ci}:${face}`, { label, list, shape, part: c.faceParts?.[face] ?? null, face });
      }
    });
    stickerFaces[itemIndex] = [...faces].map(([key, f]) => ({ key, label: f.label }));
    if (!item.stickers || !kit.images) return;
    const flat = [], after = [];
    for (const [key, s] of Object.entries(item.stickers)) {
      if (!s || !Object.hasOwn(kit.images, s.image)) continue;
      const at = faces.get(key);
      if (!at) { warn(`${group.title}: a sticker's face isn't on it at this size, so the sticker is left off.`, 'info'); continue; }
      const id = `S${stickers.length + 1}`;
      stickers.push({ id, item: itemIndex, piece: item.type, group: group.title, face: at.face, image: s.image, fit: s.fit, zoom: s.zoom ?? 1, x: s.x ?? 0.5, y: s.y ?? 0.5, ...at.shape, part: at.part });
      for (const e of at.list) e.f[e.back ? 'backSticker' : 'sticker'] = id;
      (at.part != null ? flat : after).push(at.part != null ? `${id} (${at.label.toLowerCase()}) on #${at.part}` : `${id} on the ${at.label.toLowerCase()}`);
    }
    if (flat.length) group.steps.unshift(`Stick on the stickers while the parts are flat: ${flat.join('; ')}. Peel each one and line it up with its part's edges; the joints close over them.`);
    if (after.length) group.steps.push(`Once it is glued, stick ${after.join(' and ')}.`);
  }

  // A bought rod (dowel, wire, tube), cut to length: drawn as an eight-sided
  // prism from c.from to c.to, listed in compiled.hardware, never on a sheet.
  function addRod(c, mat, group, xf, title) {
    const a = xf.p(c.from), b = xf.p(c.to);
    const axis = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.hypot(...axis);
    if (!(length > 0.01) || !(c.d > 0)) {
      warn(`${title}: the ${c.name.toLowerCase()} has no length or thickness at this size — make the piece bigger.`);
      return;
    }
    const index = hardware.length;
    prism(a, b, c.d, HARDWARE_COLORS[c.stock] || HARDWARE_COLORS.dowel, { material: mat.id, hardware: index });
    const h = { name: c.name, stock: c.stock, d: c.d, length, group: group.title, item: currentItem, from: a, to: b };
    h.text = `Cut ${hardwareName(c.stock, c.d)} ${Math.floor(length + 1e-6)} mm long for the ${c.name.toLowerCase()}.`;
    hardware.push(h);
    group.steps.push(h.text);
  }

  // An outline stood up to a height: in board a stack of layers cut to the
  // outline; in card a side strip (in lengths that fit the sheet) curled
  // round, its edge tabs folded in and a cap glued on each end.
  function compilePrism(c, mat, group, xf, title) {
    if (mat.kind === 'fabric') { warn(`${title}: ${mat.name} can't make a ${c.name.toLowerCase()} — choose board or cardstock.`); return; }
    if (!(c.h > 0.01) || !(c.outline?.length >= 3)) { warn(`${title}: the ${c.name.toLowerCase()} has no size at this size — make the piece bigger.`); return; }
    const mt = mat.thickness;
    // board, or card too low to curl a strip round (a table top): a stack of layers
    if (mat.kind === 'board' || c.h < STRIP_LEAST * minJointFeature(machine, mat)) {
      const k = Math.max(1, Math.round(c.h / mt));
      if (Math.abs(k * mt - c.h) > 0.5 * mt + 1e-6) warn(`${title}: ${c.name} is ${(k * mt).toFixed(1)} mm tall in ${k} layers of ${mat.name}, not ${c.h.toFixed(1)} mm.`);
      const ids = [];
      for (let i = 0; i < k; i++) {
        const pid = addPart(group, `${c.name} layer ${i + 1}`, mat, [c.outline]);
        if (k > 1) parts.at(-1).build = { unit: `${group.title}/${c.name}`, role: 'layer' };
        add3d(2, [c.outline], { o: [0, 0, (i + 1) * mt], U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, 1] }, xf, mat.color, { cull: false, thickness: mt, material: mat.id, part: pid, face: i === k - 1 ? 'top' : undefined });
        ids.push(pid);
      }
      group.steps.push(k > 1 ? `${c.name}: glue layers ${fmtIds(ids)} into a stack, edges flush, and press it flat under a book while it sets.` : `${c.name} (${fmtIds(ids)}) is a single layer: glue it in place.`);
      faceParts = { top: ids.at(-1), bottom: ids[0], side: null };
      return;
    }
    const [sw, sh] = effectiveSheet(mat, machine).map((v) => v - 2 * SHEET_MARGIN);
    const strips = prismStrip(c.outline, c.h, { tabWidth, maxLen: Math.max(sw, sh) - 2 * tabWidth, mf: minJointFeature(machine, mat) });
    // the build guide curls the strip and glues the caps in one step (T4)
    const unit = `${group.title}/${c.name}`;
    const sideIds = strips.map((st, k) => { const id = addPart(group, strips.length > 1 ? `${c.name} side ${k + 1}` : `${c.name} side`, mat, st.polys, st.scores, st.scores); parts.at(-1).build = { unit, role: 'strip' }; return id; });
    const capIds = ['top', 'bottom'].map((cap) => { const id = addPart(group, `${c.name} ${cap}`, mat, [c.outline]); parts.at(-1).build = { unit, role: 'cap' }; return id; });
    for (const f of prismFaces(c.outline, c.h)) {
      const pid = f.cap ? capIds[f.cap === 'top' ? 0 : 1] : sideIds[Math.max(0, strips.findIndex((st) => f.at < st.to - 1e-6))];
      add3d(2, f.polys, f.plane, xf, mat.color, { cull: false, thickness: mt, material: mat.id, part: pid, face: f.cap || 'side' });
    }
    // a side cut in several lengths takes its one long wrap once it is curled round
    faceParts = { side: sideIds.length === 1 ? sideIds[0] : null, top: capIds[0], bottom: capIds[1] };
    group.steps.push(`${c.name}: crease the fold lines on ${fmtIds(sideIds)}, curl ${sideIds.length > 1 ? 'the lengths into a ring, each end tab under the next length' : 'it into a ring and glue the end tab inside the other end'}, fold the edge tabs in and glue caps ${fmtIds(capIds)} onto them.`);
  }

  function compileBox(c, mat, group, xf, title, others = null, opts = {}) {
    let [bw, bd, bh] = c.size;
    const mt = mat.thickness;
    // an open board box (a shelf, a cabinet) too thin to joint keeps its
    // opening: it grows to the least size whose panels the cutter can make
    if (mat.kind === 'board' && !c.solid && c.faces.length < 6) {
      const least = 2 * mt + minJointFeature(machine, mat);
      const grown = [bw, bd, bh].map((v) => Math.max(v, least));
      if (grown.some((v, i) => v > c.size[i] + 1e-9)) {
        warn(`${title}: ${c.name} is made ${grown.map((v) => v.toFixed(1)).join(' × ')} mm, the least ${mat.name} can joint — make it bigger or use thinner board.`, 'info');
        // a wall piece keeps its back on the wall: the extra depth goes out into the room
        if (opts.wall && grown[1] > bd) {
          const dy = grown[1] - bd, inner = xf;
          xf = { p: (q) => inner.p(v3.add(q, [0, -dy, 0])), n: inner.n };
        }
        [bw, bd, bh] = grown;
      }
    }
    if (c.shelvesAsked > (c.shelves || []).length) {
      warn(`${title}: only ${(c.shelves || []).length} of the ${c.shelvesAsked} shelves fit in the ${c.name.toLowerCase()} with at least ${MIN_SHELF_OPENING} mm between them — make it taller for more.`, 'info');
    }
    if (mat.kind === 'fabric') {
      warn(`${title}: ${mat.name} can't make boxes — choose board or cardstock.`);
      return;
    }
    // A block too thin to joint (the panels across it would be slivers the
    // cutter can't make), or one the piece asks to be solid, is laminated:
    // layers of the material stacked across its thinnest side.
    const dims = [bw, bd, bh];
    const ax = dims.indexOf(Math.min(...dims));
    // only a closed box can become a block: an open one (a shelf, a cabinet)
    // would lose the opening it exists for, so it just gets a warning
    const thin = mat.kind === 'board' && c.faces.length >= 4 && dims[ax] - 2 * mt < minJointFeature(machine, mat);
    if (c.solid || (thin && c.faces.length === 6)) {
      const nearFace = ['left', 'front', 'bottom'][ax], farFace = ['right', 'back', 'top'][ax];
      // holes in the far face (top, right, back) go through every layer but
      // the first, so whatever stands in them rests on that first layer, and
      // near-face holes through every layer but the last
      const holes = c.holes || {}, scores = c.scores || {};
      const far = holes[farFace] || [], near = holes[nearFace] || [];
      // whole layers seldom make exactly the block's thickness: the nearest
      // count can come out thicker, so the stack grows out of whichever face
      // has nothing beside it (an arm's outer side, not into the seat). With
      // parts on both sides the piece itself must space them by whole layers
      // (see the book stack); if it doesn't, say so.
      const least = far.length || near.length ? 2 : 1;
      const k = Math.max(least, Math.round(dims[ax] / mt));
      let shift = 0; // where the stack starts along the axis, from the near face
      const over = k * mt - dims[ax];
      if (Math.abs(over) > 1e-6 && others) {
        const lo = [0, 0, 0], hi = [bw, bd, bh];
        const beyond = (a, b) => { const l = [...lo], h = [...hi]; l[ax] = a; h[ax] = b; return [l, h]; };
        const around = others();
        const clear = (region) => !around.some((o) => boxesMeet(region, o));
        // free on both sides: keep the face that is on the outside of the
        // piece fixed (both, so half each way, when the block is centred in it)
        const outward = () => {
          const pc = others.piece;
          if (!pc) return 0;
          const dl = -pc[0][ax], dr = pc[1][ax] - dims[ax];
          return Math.abs(dl - dr) < 0.01 ? -over / 2 : dl < dr ? 0 : -over;
        };
        if (over > 0) {
          const farClear = clear(beyond(dims[ax], dims[ax] + over)), nearClear = clear(beyond(-over, 0));
          if (farClear && nearClear) shift = outward();
          else if (farClear) shift = 0;
          else if (nearClear) shift = -over;
          else if (over > STACK_TOL) warn(`${title}: ${c.name} is ${(k * mt).toFixed(1)} mm thick in ${k} layers of ${mat.name}, ${over.toFixed(1)} mm more than its ${dims[ax].toFixed(1)} mm space, so it runs into the parts beside it by that much — make its space a whole number of layers or use another board.`);
        } else {
          // thinner than its space: the stack sits against whatever is
          // beside it (an arm against the seat, on either side of a chair),
          // so the gap is left on the open side where nothing shows it
          const EPS = 0.01;
          const nearBusy = !clear(beyond(-EPS, 0)), farBusy = !clear(beyond(dims[ax], dims[ax] + EPS));
          if (farBusy && !nearBusy) shift = -over;
          else if (farBusy && nearBusy) shift = -over / 2; // between two parts: the gap shared, not all on one side
          else if (!nearBusy) shift = outward();
        }
      }
      if (Math.abs(k * mt - dims[ax]) > 0.5 * mt + 1e-6) warn(`${title}: ${c.name} is ${(k * mt).toFixed(1)} mm thick in ${k} layers of ${mat.name}, not ${dims[ax].toFixed(1)} mm.`);
      const lost = FACE_NAMES.filter((f) => f !== nearFace && f !== farFace && ((holes[f] || []).length || (scores[f] || []).length));
      if (lost.length || (c.shelves || []).length) warn(`${title}: ${c.name} is a solid block, so its ${[...lost, ...((c.shelves || []).length ? ['shelves'] : [])].join(', ')} ${lost.length + ((c.shelves || []).length ? 1 : 0) > 1 ? 'are' : 'is'} left out.`);
      const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
      const ids = [];
      for (let i = 0; i < k; i++) {
        const [plane, poly] = ax === 2 ? [{ o: [0, 0, shift + (i + 1) * mt], U: X, V: Y, n: Z }, rectPoly(0, 0, bw, bd)]
          : ax === 0 ? [{ o: [shift + i * mt, 0, 0], U: Y, V: Z, n: [-1, 0, 0] }, rectPoly(0, 0, bd, bh)]
          : [{ o: [0, shift + i * mt, 0], U: X, V: Z, n: [0, -1, 0] }, rectPoly(0, 0, bw, bh)];
        const polys = [poly, ...(i > 0 ? far : []), ...(i < k - 1 ? near : [])];
        // the outside layers keep the face's score lines (drawers, keys, doors)
        const sc = [...(i === 0 ? scores[nearFace] || [] : []), ...(i === k - 1 ? scores[farFace] || [] : [])];
        const pid = addPart(group, `${c.name} layer ${i + 1}`, mat, polys, sc);
        parts.at(-1).build = { unit: `${group.title}/${c.name}`, role: 'layer' }; // T4: one block, glued up in a stack
        // a stack's layers face the near side across x and y, the far (top) side across z
        const [front, back] = ax === 2 ? [i === k - 1 ? scores[farFace] : null, i === 0 ? scores[nearFace] : null] : [i === 0 ? scores[nearFace] : null, i === k - 1 ? scores[farFace] : null];
        add3d(2, polys, plane, xf, mat.color, { cull: false, thickness: mt, material: mat.id, part: pid, scores: front, backScores: back, face: (ax === 2 ? i === k - 1 : i === 0) ? (ax === 2 ? farFace : nearFace) : undefined, backFace: (ax === 2 ? i === 0 : i === k - 1) ? (ax === 2 ? nearFace : farFace) : undefined });
        ids.push(pid);
      }
      group.steps.push(`${c.name}: glue layers ${fmtIds(ids)} into a stack, edges flush, and press it flat under a book while it sets.`);
      faceParts = { [nearFace]: ids[0], [farFace]: ids.at(-1) };
      return;
    }
    // the openings between shelves, for printed book spines (a box with a back to glue them on)
    const zs = [...(c.shelves || [])].sort((a, b) => a - b);
    const has = (f) => c.faces.includes(f);
    c.bays = zs.length && has('back') && has('left') && has('right')
      ? [has('bottom') ? mt : 0, ...zs.map((z) => z + mt)].map((lo, k) => ({ w: bw - 2 * mt, h: (k < zs.length ? zs[k] : (has('top') ? bh - mt : bh)) - lo })).filter((b) => b.w > 1 && b.h > 1)
      : [];
    if (mat.kind === 'board') {
      // open boxes show their insides, so only cull back faces of closed ones
      const closed = c.faces.length === 6;
      const res = buildBox({ W: bw, D: bd, H: bh, t: mt, faces: c.faces, shelves: c.shelves || [], scores: c.scores || {}, holes: c.holes || {}, fingerWidth: jointWidth(mat), minFeature: minJointFeature(machine, mat) });
      checkFingers(res.minFinger, mat, title);
      const ids = res.panels.map((pn) => {
        const pid = addPart(group, `${c.name} ${pn.face}`, mat, [pn.outline, ...pn.holes], pn.scores);
        add3d(2, [pn.outline, ...pn.holes], faceFrame(pn.face, bw, bd, bh), xf, mat.color, { cull: closed, thickness: mt, material: mat.id, part: pid, scores: pn.scores, face: pn.face });
        faceParts[pn.face] = pid;
        return pid;
      });
      const shelfIds = res.shelves.map((sp, k) => {
        const pid = addPart(group, `${c.name} shelf ${k + 1}`, mat, [sp.outline]);
        add3d(2, [sp.outline], { o: [sp.x0, sp.y0, sp.z + mt], U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, 1] }, xf, mat.color, { cull: true, thickness: mt, material: mat.id, part: pid });
        return pid;
      });
      group.steps.push(`${c.name}: dry-fit panels ${fmtIds(ids)} — the tabs drop into their notches. Glue and hold square until set.`);
      if (shelfIds.length) group.steps.push(`Slide shelves ${fmtIds(shelfIds)} into the slots in the sides${c.faces.includes('back') ? ' and back' : ''} before the second side goes on.`);
      if (c.scores && Object.values(c.scores).some((l) => l.length)) group.steps.push('The score lines on the front only mark drawers/doors — don\'t fold them. Set the Knife Blade layer to "Draw" or skip them if you prefer.');
      return;
    }
    // card: fold-up net
    let net = foldNet({ W: bw, D: bd, H: bh, faces: c.faces, tabWidth, scores: c.scores || {}, holes: c.holes || {} });
    if (net.pieces.some((pc) => { const b = bbox(pc.polys); return !fitsSheet(mat, b.w, b.h); })) {
      net = foldNet({ W: bw, D: bd, H: bh, faces: c.faces, tabWidth, scores: c.scores || {}, holes: c.holes || {}, separate: true });
    }
    const ids = net.pieces.map((pc, k) => addPart(group, net.pieces.length > 1 ? `${c.name} ${pc.faces[0]}` : `${c.name} net`, mat, pc.polys, pc.scores, pc.folds));
    for (const f of c.faces) {
      const [a, b] = f === 'bottom' || f === 'top' ? [bw, bd] : f === 'front' || f === 'back' ? [bw, bh] : [bd, bh];
      const k = net.pieces.findIndex((pc) => pc.faces.includes(f));
      add3d(2, [rectPoly(0, 0, a, b), ...((c.holes || {})[f] || [])], faceFrame(f, bw, bd, bh), xf, mat.color, { cull: c.faces.length === 6, thickness: mt, material: mat.id, part: ids[k >= 0 ? k : 0], scores: (c.scores || {})[f], face: f });
      faceParts[f] = ids[k >= 0 ? k : 0];
    }
    const shelfIds = (c.shelves || []).map((z, k) => {
      const y0 = c.faces.includes('front') ? mt : 0;
      const sw = bw - 2 * mt, sd = bd - y0 - (c.faces.includes('back') ? mt : 0);
      const pc = tabbedRect(sw, sd, [false, true, c.faces.includes('back'), true], Math.min(tabWidth, z - mt));
      const pid = addPart(group, `${c.name} shelf ${k + 1}`, mat, pc.polys, pc.scores, pc.scores);
      // drawn as the flat shelf between the sides (its tabs fold down out of sight)
      add3d(2, [rectPoly(0, 0, sw, sd)], { o: [mt, y0, z + mt], U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, 1] }, xf, mat.color, { cull: false, thickness: mt, material: mat.id, part: pid });
      return pid;
    });
    group.steps.push(`${c.name}: crease every score line on ${fmtIds(ids)} (a ruler and bone folder help), fold it up and glue the tabs on the inside.`);
    if (c.scores && Object.values(c.scores).some((l) => l.length)) group.steps.push('The score lines inside the faces only mark drawers/doors: score them lightly but don\'t fold them.');
    if (shelfIds.length) group.steps.push(`Fold the tabs of shelves ${fmtIds(shelfIds)} down and glue them inside at even heights.`);
  }

  // card shades round their bulbs: cut from the trim card (any card if the trim is board)
  if (shadeJob) {
    currentItem = null; // not part of any piece
    const trim = mats.get(room.trimMaterial);
    const sm = trim?.kind === 'card' ? trim : kit.materials.find((m) => m.kind === 'card');
    if (!sm) warn('Light shades are folded from card, and this kit has no card material — add one in Materials to cut them.', 'warn');
    const ids = [];
    for (const sh of sm ? shadeJob.shades : []) {
      const net = shadeNet(sh.kind, { holeD: lighting.holeDiameter, tabWidth });
      const name = `${sh.led.label} ${sh.kind === 'ceiling' ? 'ceiling shade' : sh.kind === 'wall' ? 'wall shade' : 'lampshade'}`;
      const pid = addPart(shadeJob.group, name, sm, net[0].polys, net[0].scores, net[0].scores);
      ids.push(pid);
      const { faces, xf } = shadeFaces(sh.kind, { at: sh.at, n: sh.n, floorZ: sh.floorZ, standOn: sh.standOn, holeD: lighting.holeDiameter });
      for (const f of faces) {
        add3d(2, f.polys, f.plane, xf, sm.color, { thickness: sm.thickness, material: sm.id, part: pid });
        Object.assign(faces3d.at(-1), { lit: sh.hex, led: sh.led.src }); // the card glows with its light at night, and a click on it picks the light
      }
    }
    if (ids.length) shadeJob.group.steps.push(`Once each LED is in, glue its folded shade (${fmtIds(ids)}) over it: a wall or ceiling shade's flat side over the LED hole, the bulb poking through the hole in it; a lampshade standing round its bulb. Thin or pale card glows best.`);
  }

  // ------------------------------------------------------------- materials
  const usedMats = [...new Set(parts.map((p) => p.material))].map((id) => mats.get(id));
  for (const m of usedMats) {
    if (!machine.tools.includes(m.tool)) {
      warn(`${m.name} needs the ${TOOL_NAMES[m.tool]}, which the ${machine.name} can't use — switch machines or materials.`, 'error');
    }
  }

  // ------------------------------------------------------------ thin strips
  // a strip of material narrower than the cutter's smallest clean feature
  // tears or comes out ragged; at the user's own sizes and materials, say so
  // (one warning per part shape: repeated parts share it)
  const stripSeen = new Map();
  // a wall with a door keeps a deliberate DOOR_SILL strip under it (a room
  // box wall, or the same wall of a book-nook shell), and the hidden base's
  // back a strip under its hatch, all glued down along their joint: not what
  // this check is for. A wall whose opening runs off it (and its wallpaper)
  // is already warned about; its sliver isn't reported twice.
  const wallParts = (walls) => new Set([...walls].flatMap((w) => [`Room box/${ROOM_FACE_NAMES[w]}`, `Shell/${ROOM_FACE_NAMES[w]}`]));
  const doorWalls = wallParts(openings.filter((o) => o.door).map((o) => o.wall));
  const skipWalls = new Set([...wallParts(misfitWalls), ...[...misfitWalls].map((w) => `Wallpaper/${cap(w)} wallpaper`)]);
  for (const part of parts) {
    const m = mats.get(part.material);
    const where = `${part.group}/${part.name}`;
    if (!m || part.w < 1e-6 || part.h < 1e-6 || doorWalls.has(where) || skipWalls.has(where) || glueSills.has(part.id)) continue;
    const min = minJointFeature(machine, m);
    // even a big part can hide a thin strip between holes, so every part
    // shape is measured, once: repeats in this kit share one warning, and
    // shapes unchanged since the last compile come from the cache
    const shape = shapeKey(part.polys); // a hash: spelling out a facade's 100 000 points as text cost more than measuring it
    const key = `${m.id}|${shape}`;
    if (stripSeen.has(key)) continue;
    stripSeen.set(key, true);
    let w = STRIP_CACHE.get(shape);
    if (w === undefined) {
      if (STRIP_CACHE.size > 4000) STRIP_CACHE.clear();
      w = narrowestStrip(part.polys);
      STRIP_CACHE.set(shape, w);
    }
    if (w < min - STRIP_TOL) {
      const cutter = machine.family === 'laser' ? 'laser' : TOOL_NAMES[m.tool] || 'cutter';
      warn(`${part.group}: ${part.name} (#${part.id}) has a ${w.toFixed(1)} mm strip of ${m.name}, narrower than the ${min} mm the ${cutter} cuts cleanly — make it bigger or cut it from another material.`);
    }
  }

  // ---------------------------------------------------------------- nesting
  const sheets = [];
  for (const m of usedMats) {
    const [sw, sh] = effectiveSheet(m, machine);
    const mine = parts.filter((p) => p.material === m.id);
    const packed = packBestCached(mine, sw, sh); // the same layout as packBest, reused while the parts keep their sizes
    for (const p of packed.oversize) {
      warn(`Part #${p.id} (${p.group} – ${p.name}, ${p.w.toFixed(0)}×${p.h.toFixed(0)} mm) is larger than a ${sw}×${sh} mm ${m.name} sheet. Shrink the design or use a bigger sheet/mat.`, 'error');
    }
    packed.sheets.forEach((sheet, i) => sheets.push({ ...sheet, material: m, index: i + 1, count: packed.sheets.length }));
  }

  // part codes (K5: sheet K, part 5): the labels are sized for the code, and
  // text written with part ids before the sheets were laid out names codes

  // a raised light in a lamp piece's shade lights that shade: the item faces
  // close round the bulb glow with it at night (not the stem or the base)
  for (const r of raisedLeds) {
    if (r.own) continue;
    for (const f of faces3d) {
      if (f.item == null || f.glow || f.lit) continue;
      if (f.polys[0].every((q) => Math.abs(q[0] - r.bulb[0]) <= 10 && Math.abs(q[1] - r.bulb[1]) <= 10 && Math.abs(q[2] - r.bulb[2]) <= 8)) f.lit = r.hex;
    }
  }

  const compiled = {
    parts, groups, faces3d, sheets, warnings, usedMats, machine, hardware, stickers, prints, stickerFaces,
    codes: null, // part id → code (K5), see src/codes.js
    hashNames: hashNames(kit), // names with a # of their own, which codeText leaves alone
    dims: { W, D, H, Wi, Di, Hi, t }, lighting, openings, ceiling: !!room.ceiling,
    shell, // T2 shells: { type, dims, joints (by part id), lights } or null
  };
  codeParts(compiled); // K5: sheet K, part 5; labels sized for the code
  return compiled;
}
