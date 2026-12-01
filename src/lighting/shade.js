// A light's card shade (`led.shade: true`): a little folded tube of card
// round the bulb, cut with the kit, so a wall or ceiling light is a sconce
// or a hood instead of a bare glow on the wallpaper, and a light standing
// on a table is a table lamp.
//
//   wall:    a tube open top and bottom, its back glued flat on the wall
//            round the LED hole (the bulb pokes through the hole in it)
//   ceiling: a hood, open at the bottom, its top glued on the ceiling
//   floor:   a tube open top and bottom standing round the bulb (on a
//            table, with the light's height: see led.height)
//
// Sizes are real mm, not scaled: the shade has to fit a real LED.

import { foldNet } from '../fold.js';
import { ellipsePoly, rectPoly } from '../geometry.js';
import { faceFrame } from '../box.js';

/** Shade size (mm): W across, D out from the wall, H tall; the bulb sits `bulb` up from its bottom. */
export const SHADE = { W: 12, D: 9, H: 11, bulb: 5 };
const FACES = {
  wall: ['front', 'back', 'left', 'right'],
  ceiling: ['top', 'front', 'back', 'left', 'right'],
  floor: ['front', 'back', 'left', 'right'],
};
const add = (a, b) => a.map((v, i) => v + b[i]);
const mul = (a, s) => a.map((v) => v * s);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Which shade a planned light gets ('wall', 'ceiling', 'floor'), or null for none. */
export function shadeKind(led) {
  if (!led?.shade) return null;
  return led.face === 'top' ? 'ceiling' : led.face === 'bottom' ? 'floor' : 'wall';
}

/** The hole the LED goes through (in the shade's back or top), panel coords. */
function ledHole(kind, holeD) {
  const r = holeD / 2 + 0.2;
  if (kind === 'wall') return { back: [ellipsePoly(SHADE.W / 2, SHADE.bulb, r, r, 20)] };
  if (kind === 'ceiling') return { top: [ellipsePoly(SHADE.W / 2, SHADE.D / 2, r, r, 20)] };
  return {};
}

/** The shade's cut net: [{ polys, scores }] (one piece). */
export function shadeNet(kind, { holeD = 3, tabWidth = 4 } = {}) {
  const { W, D, H } = SHADE;
  return foldNet({ W, D, H, faces: FACES[kind], tabWidth: Math.min(tabWidth, 4), holes: ledHole(kind, holeD) }).pieces;
}

/**
 * The shade's faces in the room: [{ polys, plane }] for the compiler's add3d,
 * with the transform `xf` that places shade-box coordinates in the room.
 * `at` is the bulb (world mm); `n` the room surface's inward normal (wall and
 * ceiling); `floorZ` the lowest the shade may stand (floor); `standOn` the
 * top of the piece it stands on, if any (floor).
 */
export function shadeFaces(kind, { at, n, up = [0, 0, 1], floorZ = 0, standOn, holeD = 3 }) {
  const { W, D, H, bulb } = SHADE;
  let a, b, c, o;
  if (kind === 'wall') {
    c = up; b = mul(n, -1); a = cross(b, c); // the box's back (y = D) on the wall
    o = add(add(at, mul(a, -W / 2)), add(mul(b, -D), mul(c, -bulb)));
  } else if (kind === 'ceiling') {
    c = mul(n, -1); a = [1, 0, 0]; b = cross(c, a); // its top (z = H) on the ceiling
    o = add(add(at, mul(a, -W / 2)), add(mul(b, -D / 2), mul(c, -H)));
  } else {
    a = [1, 0, 0]; b = [0, 1, 0]; c = [0, 0, 1]; // standing, the bulb inside
    const z0 = Number.isFinite(standOn) ? standOn : Math.max(floorZ, at[2] - bulb); // on the table under it, if any
    o = [at[0] - W / 2, at[1] - D / 2, z0];
  }
  const lin = (q) => add(add(mul(a, q[0]), mul(b, q[1])), mul(c, q[2]));
  const xf = { p: (q) => add(o, lin(q)), n: lin };
  const holes = ledHole(kind, holeD);
  const faces = FACES[kind].map((f) => {
    const [u, v] = f === 'top' || f === 'bottom' ? [W, D] : f === 'front' || f === 'back' ? [W, H] : [D, H];
    return { face: f, polys: [rectPoly(0, 0, u, v), ...(holes[f] || [])], plane: faceFrame(f, W, D, H) };
  });
  return { faces, xf };
}
