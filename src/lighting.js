// LED planning: wire holes through the panels, and wire routes along the
// outside of the room box to the power box (battery pack or USB).
//
// Routes are computed on an unfolded "cross" of the room's outer surfaces,
// with the back wall in the middle, the side walls folded out to its sides
// and the ceiling / floor folded out above and below it:
//
//              [ ceiling ]
//   [ left ]   [  back   ]   [ right ]
//              [  floor  ]
//
// Net coordinates are millimetres as seen from INSIDE the room (x right,
// y up, origin at the back wall's bottom-left corner). The map is drawn
// mirrored (seen from behind), which is the side you work on when wiring.

import { ellipsePoly, pointInPolygon, bbox, distToPolys } from './geometry.js';
import { planCircuit, supplyFor, SUPPLIES } from './lighting/circuit.js';
import { EFFECTS, effectOf, effectLoad, effectWarnings, effectValue, cleanEffectFields } from './lighting/effects.js';
import { planCutouts } from './lighting/cutouts.js';
import { planCover, coverRange } from './lighting/cover.js';
import { wiredLights, planShellLed } from './lighting/shell.js';
import { baseLayout, SWITCHES, SWITCH_FACES } from './lighting/base.js';
import { effectHoles, planMotion } from './lighting/motion.js';

export const LED_COLORS = {
  warm: { name: 'Warm white', hex: '#ffc767' },
  cool: { name: 'Cool white', hex: '#dfeeff' },
  amber: { name: 'Amber', hex: '#ff9b3d' },
  pink: { name: 'Pink', hex: '#ff8cc6' },
  green: { name: 'Green', hex: '#8ef0a0' },
};
export const POWER_KINDS = {
  battery: 'Battery box with switch (2×AA, 2×AAA or CR2032)',
  usb: 'USB cable with inline switch',
};
export const WIRE_COLORS = ['#e0582f', '#2f7fe0', '#2aa36b', '#b04fd6', '#d1a20f', '#14a3b8', '#d6336c', '#6b7a1f'];

/** Map a point in a room panel's (u, v) coordinates onto the unfolded net. */
export function netPoint(face, u, v, { W, D, H }) {
  switch (face) {
    case 'back': return [u, v];
    case 'left': return [u - D, v];
    case 'right': return [W + D - u, v];
    case 'top': return [u, H + D - v];
    case 'bottom': return [u, v - D];
    default: throw new Error(`no net position for ${face}`);
  }
}

/** Rectangle of each face on the net. */
export function netFaces(dims, ceiling) {
  const { W, D, H } = dims;
  const faces = [
    { face: 'back', name: 'Back wall', x0: 0, y0: 0, x1: W, y1: H },
    { face: 'left', name: 'Left wall', x0: -D, y0: 0, x1: 0, y1: H },
    { face: 'right', name: 'Right wall', x0: W, y0: 0, x1: W + D, y1: H },
    { face: 'bottom', name: 'Floor', x0: 0, y0: -D, x1: W, y1: 0 },
  ];
  if (ceiling) faces.push({ face: 'top', name: 'Ceiling', x0: 0, y0: H, x1: W, y1: H + D });
  return faces;
}

// Point where a route leaves `face` for the back wall, keeping its other coordinate.
function seam(face, [x, y], { W, H }) {
  switch (face) {
    case 'left': return [0, y];
    case 'right': return [W, y];
    case 'top': return [x, H];
    case 'bottom': return [x, 0];
    default: return [x, y];
  }
}

const segHitsBox = ([ax, ay], [bx, by], b) => {
  const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
  return x1 > b.x0 && x0 < b.x1 && y1 > b.y0 && y0 < b.y1;
};
const pathLength = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

/**
 * Route from a to b ({face, p: net point}) along the outside surfaces,
 * through the back wall when they're on different faces. Tries both L-shaped
 * orders on the back wall and prefers one that avoids the openings.
 */
export function routeWire(a, b, dims, obstacles = []) {
  const start = a.p, end = b.p;
  const crosses = (pts) => obstacles.some((o) => pts.slice(1).some((p, i) => segHitsBox(pts[i], p, o)));
  const clean = (pts) => pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-6);
  const options = [];
  if (a.face === b.face) {
    options.push([start, [end[0], start[1]], end], [start, [start[0], end[1]], end]);
  } else {
    const e1 = a.face === 'back' ? start : seam(a.face, start, dims);
    const e2 = b.face === 'back' ? end : seam(b.face, end, dims);
    for (const mid of [[e2[0], e1[1]], [e1[0], e2[1]]]) options.push([start, e1, mid, e2, end]);
  }
  const routes = options.map(clean);
  const clear = routes.find((r) => !crosses(r)) || (obstacles.length ? detour(start, end, dims, obstacles) : null);
  return { points: clear || routes[0], crossesOpening: !clear };
}

// how far (mm) a detour keeps from an opening, where the wall leaves room
const DETOUR_CLEAR = 3;
// a bend costs this much (mm of wire) when picking among detours: fewer bends are easier to tape down
const BEND_COST = 8;
// grid lines per axis past which a detour isn't searched (a shell full of windows)
const DETOUR_MAX_LINES = 160;

/**
 * The shortest axis-aligned path from `start` to `end` over the walls (the
 * net faces) that keeps off every obstacle, or null. Searches the grid made
 * by the wall edges, the two ends and lines just clear of each obstacle.
 */
function detour(start, end, dims, obstacles) {
  const faces = netFaces(dims, !!dims.ceiling);
  const onNet = (x, y) => faces.some((f) => x >= f.x0 - 1e-6 && x <= f.x1 + 1e-6 && y >= f.y0 - 1e-6 && y <= f.y1 + 1e-6);
  const xsSet = new Set([start[0], end[0]]), ysSet = new Set([start[1], end[1]]);
  for (const f of faces) { xsSet.add(f.x0); xsSet.add(f.x1); ysSet.add(f.y0); ysSet.add(f.y1); }
  for (const o of obstacles) {
    // only lines clear of the opening: a detour never hugs its edge
    for (const x of [o.x0 - DETOUR_CLEAR, o.x1 + DETOUR_CLEAR]) xsSet.add(x);
    for (const y of [o.y0 - DETOUR_CLEAR, o.y1 + DETOUR_CLEAR]) ysSet.add(y);
  }
  const xs = [...xsSet].sort((a, b) => a - b), ys = [...ysSet].sort((a, b) => a - b);
  if (xs.length > DETOUR_MAX_LINES || ys.length > DETOUR_MAX_LINES) return null;
  const nx = xs.length, ny = ys.length;
  const blocked = (x, y) => !onNet(x, y) || obstacles.some((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1);
  const node = (i, j) => j * nx + i;
  const open = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) open[node(i, j)] = blocked(xs[i], ys[j]) ? 0 : 1;
  // a step between neighbouring grid points is clear when its middle is (grid lines include every edge)
  const stepOk = (i, j, i2, j2) => open[node(i, j)] && open[node(i2, j2)] && !blocked((xs[i] + xs[i2]) / 2, (ys[j] + ys[j2]) / 2);
  const si = xs.indexOf(start[0]), sj = ys.indexOf(start[1]), ei = xs.indexOf(end[0]), ej = ys.indexOf(end[1]);
  // Dijkstra over (grid point, direction of travel): 0 none, 1 along x, 2 along y
  const N = nx * ny * 3, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const s0 = node(si, sj) * 3;
  dist[s0] = 0;
  const heap = [[0, s0]];
  const push = (d, k) => { heap.push([d, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  let goal = -1;
  while (heap.length) {
    const [d, k] = pop();
    if (done[k]) continue;
    done[k] = 1;
    const n = Math.floor(k / 3), dir = k % 3, i = n % nx, j = Math.floor(n / nx);
    if (i === ei && j === ej) { goal = k; break; }
    for (const [di, dj, nd] of [[1, 0, 1], [-1, 0, 1], [0, 1, 2], [0, -1, 2]]) {
      const i2 = i + di, j2 = j + dj;
      if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny || !stepOk(i, j, i2, j2)) continue;
      const k2 = node(i2, j2) * 3 + nd;
      const d2 = d + Math.abs(xs[i2] - xs[i]) + Math.abs(ys[j2] - ys[j]) + (dir && dir !== nd ? BEND_COST : 0);
      if (d2 < dist[k2]) { dist[k2] = d2; prev[k2] = k; push(d2, k2); }
    }
  }
  if (goal < 0) return null;
  const pts = [];
  for (let k = goal; k >= 0; k = prev[k]) { const n = Math.floor(k / 3); pts.push([xs[n % nx], ys[Math.floor(n / nx)]]); }
  pts.reverse();
  // keep only the corners
  return pts.filter((p, i) => i === 0 || i === pts.length - 1
    || !((p[0] === pts[i - 1][0] && p[0] === pts[i + 1][0]) || (p[1] === pts[i - 1][1] && p[1] === pts[i + 1][1])));
}

// Values a kit's lighting may hold. A kit from a link, a file or the gallery
// skips the inspector, and these end up in the plan's markup and the maps.
const LIGHT_WALLS = ['back', 'left', 'right'];
const LED_MOUNTS = ['wall', 'ceiling', 'floor'];
const POWER_MOUNTS = ['outside', 'flush', 'base']; // MOUNT_OPTIONS in ui/t5.js
/** Most lights a kit keeps: more is no room anyone builds, and each one is routed. */
export const MAX_LEDS = 200;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const oneOf = (list) => list.join(', ');
/** Where a light or the power box may sit (cm): wider than any room, but never Infinity. */
const PLACE_RANGE = [-20000, 20000];
/** A number of cm held to `range`: 'what's wrong' text, or '' when it's fine. */
const placeProblem = (v, [lo, hi]) => (!isNum(v) ? 'must be a number of cm' : v < lo || v > hi ? `must be a number of cm from ${lo} to ${hi}` : '');
const clampPlace = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
/**
 * The range for a light's or the power box's `key`: PLACE_RANGE, or in a
 * shelled kit `places` ({ width, depth, height } as [lo, hi] cm from the
 * shell's own room, see shellPlaces in kit.js), since a shell sizes its roof to them.
 */
function placeRange(key, wall, places) {
  if (!places) return PLACE_RANGE;
  if (key === 'elev') return places.height;
  if (key === 'x') return places.width;
  if (key === 'y') return places.depth;
  if (wall === 'back') return places.width;
  if (LIGHT_WALLS.includes(wall)) return places.depth;
  return places.width[1] > places.depth[1] ? places.width : places.depth;
}

/**
 * The one cleaning pass for kit.lighting: values that are present and wrong
 * are replaced (or removed, so their default applies), missing ones are left
 * alone. Returns the cleaned copy and a `field: what's wrong` list.
 */
export function cleanLighting(L, at = '', places = null) {
  const problems = [];
  const bad = (path, msg) => problems.push(`${[at, path].filter(Boolean).join('.')} ${msg}`);
  if (!isObj(L)) {
    if (L != null) bad(at ? '' : 'lighting', 'must be an object');
    return { lighting: {}, problems };
  }
  const out = { ...L };
  if ('enabled' in out && typeof out.enabled !== 'boolean') { bad('enabled', 'must be true or false'); out.enabled = !!out.enabled; }
  if ('holeDiameter' in out && !(isNum(out.holeDiameter) && out.holeDiameter >= 1 && out.holeDiameter <= 8)) {
    bad('holeDiameter', 'must be a number of mm from 1 to 8');
    out.holeDiameter = isNum(out.holeDiameter) ? Math.min(8, Math.max(1, out.holeDiameter)) : 3;
  }
  if ('power' in out) {
    if (!isObj(out.power)) { bad('power', 'must be an object'); delete out.power; } else {
      const p = out.power = { ...out.power };
      const pick = (key, list, fallback) => {
        if (!(key in p) || list.includes(p[key])) return;
        bad(`power.${key}`, `must be one of ${oneOf(list)}`);
        if (fallback === undefined) delete p[key]; else p[key] = fallback;
      };
      pick('wall', LIGHT_WALLS, 'back');
      pick('kind', Object.keys(POWER_KINDS), 'battery');
      pick('supply', Object.keys(SUPPLIES));
      pick('mount', POWER_MOUNTS);
      pick('switch', Object.keys(SWITCHES));
      pick('switchAt', SWITCH_FACES);
      for (const key of ['pos', 'elev']) {
        const range = placeRange(key, p.wall, places);
        const why = key in p && placeProblem(p[key], range);
        if (why) { bad(`power.${key}`, why); p[key] = isNum(p[key]) ? clampPlace(p[key], range) : 20; }
      }
    }
  }
  if ('leds' in out) {
    if (!Array.isArray(out.leds)) { bad('leds', 'must be a list'); out.leds = []; } else {
      if (out.leds.length > MAX_LEDS) bad('leds', `has ${out.leds.length} lights; only the first ${MAX_LEDS} are kept`);
      out.leds = out.leds.slice(0, MAX_LEDS).map((l, i) => {
        if (isObj(l)) return cleanLed(l, (path, msg) => bad(`leds[${i}].${path}`, msg), places);
        bad(`leds[${i}]`, 'must be an object');
        return null;
      }).filter(Boolean);
    }
  }
  if ('cover' in out) {
    if (!isObj(out.cover)) { bad('cover', 'must be an object'); delete out.cover; } else {
      const c = out.cover = { ...out.cover };
      if ('enabled' in c && typeof c.enabled !== 'boolean') { bad('cover.enabled', 'must be true or false'); c.enabled = !!c.enabled; }
      for (const key of ['frameMaterial', 'panelMaterial']) if (key in c && typeof c[key] !== 'string') { bad(`cover.${key}`, 'must be a material id'); delete c[key]; }
      const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);
      if ('moved' in c && !(isObj(c.moved) && pair(c.moved.from) && pair(c.moved.to))) { bad('cover.moved', 'must be { from: [pos, elev], to: [pos, elev] }'); delete c.moved; }
    }
  }
  return { lighting: out, problems };
}

function cleanLed(led, bad, places) {
  const out = { ...led };
  const pick = (key, list, fallback) => {
    if (!(key in out) || list.includes(out[key])) return;
    bad(key, `must be one of ${oneOf(list)}`);
    if (fallback === undefined) delete out[key]; else out[key] = fallback;
  };
  pick('mount', LED_MOUNTS, 'wall');
  pick('wall', LIGHT_WALLS, 'back');
  pick('color', Object.keys(LED_COLORS), 'warm');
  pick('effect', Object.keys(EFFECTS));
  if ('name' in out && typeof out.name !== 'string') { bad('name', 'must be text'); out.name = ''; }
  if ('shade' in out && typeof out.shade !== 'boolean') { bad('shade', 'must be true or false'); delete out.shade; }
  if ('height' in out) { // a floor light's bulb height: up a lamp's stem, on a table
    const [, hi] = placeRange('elev', out.wall, places);
    const why = placeProblem(out.height, [0, hi]);
    if (why) { bad('height', why); if (isNum(out.height)) out.height = clampPlace(out.height, [0, hi]); else delete out.height; }
  }
  for (const key of ['pos', 'elev', 'x', 'y']) {
    const range = placeRange(key, out.wall, places);
    const why = key in out && placeProblem(out[key], range);
    if (!why) continue;
    bad(key, why);
    if (isNum(out[key])) out[key] = clampPlace(out[key], range); else delete out[key];
  }
  // numbers from a link or a file skip the inspector: hold them to its ranges
  return cleanEffectFields(out);
}

/** What is wrong with a kit's lighting, as `field: what's wrong` messages ([] when it's fine). */
export function lightingProblems(L) {
  return cleanLighting(L).problems;
}

/**
 * kit.lighting as loaded from storage, a file, a link or an undo step: fills
 * the defaults and keeps everything else it holds (the cable cover, and
 * whatever is added later) instead of rebuilding it from a fixed list.
 * Values that aren't one the app could have stored are cleaned (cleanLighting).
 */
export function normalizeLighting(L = {}, places = null) {
  const { lighting: c } = cleanLighting(L ?? {}, '', places);
  return {
    ...c,
    enabled: !!c.enabled, holeDiameter: c.holeDiameter || 3,
    power: { wall: 'back', pos: 20, elev: 20, kind: 'battery', ...(c.power || {}) },
    leds: Array.isArray(c.leds) ? c.leds : [],
  };
}

/**
 * @param lighting kit.lighting
 * @param ctx { s, t, W, D, H, Wi, Di, Hi, ceiling, wallInfo, openings, shellLights?, shellObstacles?, baseT? }
 *   baseT: thickness of the board a hidden base is cut from (default t)
 *   shellLights: LEDs a shell places itself, with wire paths to its own back-wall holes (lighting/shell.js)
 *   shellObstacles: windows in a shell's back wall (back panel polygons) for routes and the power box to avoid
 */
export function planLighting(lighting, ctx) {
  const warnings = [];
  const holes = {};
  const leds = [];
  if (!lighting?.enabled) return { enabled: false, leds, holes, warnings, parts: [], steps: [] };
  const { s, t, D, Wi, Di, Hi, wallInfo } = ctx;
  const r = Math.max(0.5, (lighting.holeDiameter || 3) / 2);

  const obstacles = ctx.openings.map((o) => {
    const b = bbox([o.poly.map(([u, v]) => netPoint(o.wall, u, v, ctx))]);
    return { x0: b.x0 - 0.5, y0: b.y0 - 0.5, x1: b.x1 + 0.5, y1: b.y1 + 0.5 };
  });
  // windows in a shell's back wall (#16): routes keep clear, the power box mustn't cover one
  for (const poly of ctx.shellObstacles || []) {
    const b = bbox([poly.map(([u, v]) => netPoint('back', u, v, ctx))]);
    obstacles.push({ x0: b.x0 - 0.5, y0: b.y0 - 0.5, x1: b.x1 + 0.5, y1: b.y1 + 0.5, window: true });
  }
  const inOpening = (face, u, v) => ctx.openings.some((o) => o.wall === face && pointInPolygon([u, v], o.poly));
  // a hole of radius r at (u, v) with less than 1 mm of board between it and an opening
  const holeNearOpening = (face, u, v) => ctx.openings.some((o) => o.wall === face && distToPolys([u, v], [o.poly]) < r + 1);
  const cm = (mm) => `${Math.ceil((mm / s) * 10) / 10} cm`; // model mm back to the kit's centimetres

  // power box (outside a wall)
  const pw = lighting.power || {};
  const pWall = wallInfo[pw.wall] ? pw.wall : 'back';
  const pu = wallInfo[pWall].u0 + (pw.pos ?? 0) * s, pv = t + (pw.elev ?? 0) * s;
  // hidden base (Rolife-style): the box sits under the room and the wires come in beside its hatch
  const base = pw.mount === 'base'
    ? baseLayout({ supply: supplyFor(pw), pos: pWall === 'back' ? pw.pos : undefined, switchAt: pw.switchAt, switchKind: pw.switch, W: ctx.W, D, t: ctx.baseT ?? t, s })
    : null;
  if (base && pWall !== 'back') {
    warnings.push({ level: 'info', msg: 'In the hidden base the battery box sits under the back of the room, in the middle — set the power box to the back wall to move it along.' });
  }
  const power = base
    ? { face: 'base', u: base.entry.x, v: 0, p: [base.entry.x, 0], kind: pw.kind || 'battery', base }
    : { face: pWall, u: pu, v: pv, p: netPoint(pWall, pu, pv, ctx), kind: pw.kind || 'battery' };
  if (base) warnings.push(...base.warnings);
  else if (pu < 0 || pu > wallInfo[pWall].u0 + wallInfo[pWall].len || pv < 0 || pv > t + Hi) {
    warnings.push(`The power box is off the ${pWall} wall — move it.`);
  }
  if (!base && pWall === 'back' && obstacles.some((o) => o.window && power.p[0] > o.x0 - 15 && power.p[0] < o.x1 + 15 && power.p[1] > o.y0 - 10 && power.p[1] < o.y1 + 10)) {
    warnings.push('The power box sits over a window in the back wall — move it lower or to one side.');
  }
  // the room's own windows and doors, on whichever wall the box is on (same reach as above)
  if (!base && ctx.openings.some((o) => {
    if (o.wall !== pWall) return false;
    const b = bbox([o.poly]);
    return pu > b.x0 - 15 && pu < b.x1 + 15 && pv > b.y0 - 10 && pv < b.y1 + 10;
  })) {
    warnings.push(`The power box sits over a window or door in the ${pWall} wall — move it lower or to one side.`);
  }

  (lighting.leds || []).forEach((led, i) => {
    const label = `L${i + 1}`;
    const title = `${label}${led.name ? ` (${led.name})` : ''}`;
    let face, u, v;
    if (led.mount === 'ceiling' || led.mount === 'floor') {
      face = led.mount === 'ceiling' ? 'top' : 'bottom';
      if (face === 'top' && !ctx.ceiling) { warnings.push(`${title} is a ceiling light, but the room has no ceiling — turn the ceiling on or move it to a wall.`); return; }
      u = t + (led.x ?? 0) * s;
      v = D - t - (led.y ?? 0) * s;
      const x = (led.x ?? 0) * s, y = (led.y ?? 0) * s;
      if (led.x < 0 || led.y < 0 || x > Wi - 1 || y > Di - 1) warnings.push(`${title} is outside the room.`);
      // its hole needs 1 mm of board left before the wall joint (or the open front edge)
      else if (x < r + 1 || y < r + 1 || x > Wi - r - 1 || y > Di - r - 1) {
        warnings.push(`${title}'s hole is on the wall joint or the front edge — move it at least ${cm(r + 1)} in from the edges.`);
      }
    } else {
      face = wallInfo[led.wall] ? led.wall : 'back';
      const wi = wallInfo[face];
      u = wi.u0 + (led.pos ?? 0) * s;
      v = t + (led.elev ?? 0) * s;
      if (u < wi.u0 + r + 1 || u > wi.u0 + wi.len - r - 1 || v < t + r + 1 || v > t + Hi - r - 1) warnings.push(`${title} is off the ${face} wall.`);
      if (inOpening(face, u, v)) warnings.push(`${title} sits inside a window or door opening.`);
      else if (holeNearOpening(face, u, v)) warnings.push(`${title}'s hole runs into a window or door — move it at least ${cm(r + 1)} clear of the opening.`);
    }
    const place = face === 'top' || face === 'bottom'
      ? { face, mount: led.mount, start: u - t, span: Wi }
      : { face, mount: led.mount, start: u - wallInfo[face].u0, span: wallInfo[face].len };
    warnings.push(...effectWarnings(led, place, title));
    const fx = effectOf(led);
    const misplaced = (fx === 'fan' && face !== 'top') || (fx === 'turntable' && face !== 'bottom'); // effectWarnings says so
    for (const h of effectHoles(misplaced ? 'steady' : fx, u, v, r)) (holes[face] ||= []).push(h); // a motor's shaft hole, a speaker grille
    const p = netPoint(face, u, v, ctx);
    // into a hidden base, a floor light's wires drop straight through its hole
    const route = base && face === 'bottom' ? { points: [p], crossesOpening: false } : routeWire({ face, p }, power, ctx, obstacles);
    if (route.crossesOpening) warnings.push(`${label}'s wire would cross a window or door on the outside — tape it around the opening by hand.`);
    const inBase = !base ? 0 : face === 'bottom' ? base.floorRun(u, v) : base.inRun;
    // a floor light can stand raised (in a lamp's shade, on a table): its wires
    // still come in through the floor hole and run up to it
    const lift = face === 'bottom' && isNum(led.height) && led.height > 0 ? led.height * s : 0;
    const length = pathLength(route.points) + t + inBase + lift;
    leds.push({
      src: i, // index in kit.lighting.leds (some lights are skipped, e.g. a ceiling light with no ceiling)
      label, name: led.name || '', mount: led.mount, face, u, v, p, color: led.color || 'warm',
      route: route.points, length, leadCm: Math.ceil((length / 10 + 3) / 5) * 5,
      effect: fx, load: effectLoad(led), misplaced,
      lift, shade: led.shade === true && !effectLoad(led)?.device, // a card shade over the bulb (not over a motor or speaker)
      size: EFFECTS[fx]?.limits?.sizeMm ? effectValue(led, 'sizeMm', fx) : Number.isFinite(led.sizeMm) ? Math.min(200, Math.max(20, led.sizeMm)) : 50,
    });
  });
  // two holes in the same panel need 1 mm of board between them
  for (let i = 0; i < leds.length; i++) for (let j = i + 1; j < leds.length; j++) {
    const a = leds[i], b = leds[j];
    if (a.face === b.face && Math.hypot(a.u - b.u, a.v - b.v) < 2 * r + 1) {
      warnings.push(`${a.label} and ${b.label} are too close: their holes overlap — move them at least ${cm(2 * r + 1)} apart.`);
    }
  }
  // LEDs the shell places itself: its own holes, wired from there (#16)
  for (const light of wiredLights(ctx.shellLights)) {
    const led = planShellLed(light, leds.length, { power, t: t + (base ? base.inRun : 0), route: (a, b) => routeWire(a, b, ctx, obstacles) });
    if (led.crossesOpening) warnings.push(`${led.label}'s wire would cross a window or door on the outside — tape it around the opening by hand.`);
    leds.push(led);
  }
  if (!base && leds.some((l) => l.face === 'bottom')) {
    warnings.push({ level: 'info', msg: 'Floor lights feed their wires underneath the room — glue 3–4 mm feet (or felt pads) under the floor so the wires aren\'t pinched.' });
  }
  const circuit = planCircuit(leds.map((l) => l.load), supplyFor(pw));
  power.supply = circuit.supply.id;
  const cut = planCutouts({ ...power, mount: base ? 'base' : pw.mount }, ctx);
  power.mount = base ? 'base' : pw.mount === 'flush' ? 'flush' : 'outside';
  power.cutouts = cut.cutouts;
  for (const c of cut.cutouts) (holes[c.face] ||= []).push(c.poly);
  warnings.push(...cut.warnings);
  warnings.push(...circuit.warnings);
  const cover = planCover({ cover: lighting.cover, leds, power, openings: ctx.openings, W: ctx.W, H: ctx.H, s, t });
  warnings.push(...cover.warnings);
  const motion = planMotion(leds.filter((l) => !l.misplaced));
  return { enabled: true, leds, holes, power, holeDiameter: r * 2, warnings, circuit, parts: [...cover.parts, ...motion.parts], steps: [...cover.steps, ...motion.steps],
    coverRange: coverRange(circuit.supply.id, { W: ctx.W, H: ctx.H, s, t }) };
}
