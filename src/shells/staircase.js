// Staircase shell: the open-front nook with a straight stair up the left
// wall, from the open front to a landing across the back.
//
// The landing is slotted into both side walls and the back wall (like the
// bookshop shelves); the stair (src/shells/stairs.js) is glued to the left
// wall and the floor, and its last rise lands on the landing top. A rail with
// baluster gaps guards the landing edge beside the stair.

import { nookWalls } from './nook.js';
import { wiredLight, under } from './wire.js';
import { buildStairs, stairCuttable } from './stairs.js';
import { panelOutline, profilePlain, profileTabs, rectPoly } from '../geometry.js';

export const STAIRCASE_DEFAULTS = {
  landingHeight: 0.5, landingDepth: 0, stairWidth: 0, steps: 0, risers: true, rail: true,
};

export const STAIRCASE_PARAMS = [
  { key: 'landingHeight', label: 'Landing height (share of the inside)', type: 'num', min: 0.25, max: 0.75, step: 0.05 },
  { key: 'landingDepth', label: 'Landing depth (0 = auto)', type: 'num', min: 0, max: 150, step: 1, unit: 'mm' },
  { key: 'stairWidth', label: 'Stair width (0 = auto)', type: 'num', min: 0, max: 80, step: 1, unit: 'mm' },
  { key: 'steps', label: 'Steps (0 = auto)', type: 'int', min: 0, max: 40 },
  { key: 'risers', label: 'Closed risers', type: 'bool' },
  { key: 'rail', label: 'Landing rail', type: 'bool' },
];

/** Headroom above and below the landing (mm). */
const HEADROOM = 30;
/** A comfortable pitch: rise / going (a full-size stair is about 0.7). */
const PITCH = 0.72;
const CLEAR = 0.1;

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)));
const tabCount = (L) => (L > 50 ? 2 : 1);
const tabsOf = (profile) => profile.filter((s) => s.d < 0);

/**
 * Steps for a stair that climbs `zTop` over `run` (mm) to a landing: `want`
 * if given, else the count whose pitch is closest to a comfortable one.
 * `pitch` limits rise/going (default: any); `hint` ends the error message.
 */
export function pickSteps(zTop, run, t, want = 0, {
  pitch: [pLo, pHi] = [0, Infinity],
  hint = 'make the landing lower or shallower, or change the step count',
  minFeature = 0,
} = {}) {
  const fits = (n) => {
    if (!(n >= 2 && zTop / n >= t + 2 && run / (n - 1) >= 3 * t)) return false;
    const p = zTop / n / (run / (n - 1));
    return p >= pLo && p <= pHi;
  };
  // a picked count also keeps its tabs, slots and risers cuttable (a tall
  // climb over a long run would otherwise get 40 tiny steps), unless none does
  const cuttable = (c) => stairCuttable({ rise: zTop / c, going: run / (c - 1), t, minFeature });
  let n = clampInt(want, 0, 40);
  for (const ok of n ? [] : [cuttable, () => true]) {
    let best = Infinity;
    for (let c = 2; c <= 40; c++) {
      if (!fits(c) || !ok(c)) continue;
      const err = Math.abs(zTop / c / (run / (c - 1)) - PITCH);
      if (err < best) { best = err; n = c; }
    }
    if (n) break;
  }
  if (!n || !fits(n)) {
    const what = n ? `${n} steps don't fit` : 'No number of steps fits';
    throw new Error(`${what} a ${zTop.toFixed(0)} mm climb over ${run.toFixed(0)} mm — ${hint}.`);
  }
  return n;
}

/** A real stair (cm): each step about 18 cm up and 25 cm deep; a landing about a metre deep. */
const REAL = { rise: 18, going: 25, landing: 100 };
/** Steeper than this (rise / going) reads as a ladder: only when nothing else fits. */
const PITCH_STEEP = 1;

/**
 * The stair from the open front to a landing `zTop` up: step count, rise,
 * going and landing depth. The count comes from a real-world rise at the
 * kit's `scale`; the run then follows a comfortable pitch, leaving the rest
 * of the depth to the landing (between a real landing, or 30 % of the depth
 * when that is less, and 60 %). A landing depth the user set fixes the run.
 * Counts whose tabs, slots and risers the cutter can't make cleanly are
 * avoided unless none fits (see stairCuttable).
 */
export function planStair({ zTop, Di, t, scale = 24, minFeature = 0, want = 0, landingDepth = 0 }) {
  const mm = (cm) => (cm * 10) / scale;
  const dMin = landingDepth > 0 ? landingDepth : Math.max(25, Math.min(Di * 0.3, mm(REAL.landing)));
  const dMax = landingDepth > 0 ? landingDepth : Math.max(dMin, Di * 0.6);
  const runMin = Di - dMax, runMax = Di - dMin;
  const R = mm(REAL.rise);
  const shape = (n) => {
    const rise = zTop / n;
    const going = clamp((rise * REAL.going) / REAL.rise, runMin / (n - 1), runMax / (n - 1));
    return { n, rise, going, ok: n >= 2 && rise >= t + 2 && going >= 3 * t && going > 0 };
  };
  const score = ({ rise, going }) => {
    const pitch = rise / going;
    return Math.abs(Math.log(rise / R)) + 0.5 * Math.abs(Math.log(pitch / PITCH)) + 4 * Math.max(0, pitch - PITCH_STEEP);
  };
  const fail = (what) => new Error(`${what} a ${zTop.toFixed(0)} mm climb over ${Math.max(0, runMax).toFixed(0)} mm — make the landing lower or shallower, or change the step count.`);
  let best = null;
  const n0 = clampInt(want, 0, 40);
  if (n0) {
    best = shape(n0);
    if (!best.ok) throw fail(`${n0} steps don't fit`);
  } else {
    const cuttable = (c) => stairCuttable({ rise: c.rise, going: c.going, t, minFeature });
    for (const keep of [cuttable, () => true]) {
      for (let n = 2; n <= 40; n++) {
        const c = shape(n);
        if (c.ok && keep(c) && (!best || score(c) < score(best))) best = c;
      }
      if (best) break;
    }
    if (!best) throw fail('No number of steps fits');
  }
  return { steps: best.n, rise: best.rise, going: best.going, landingDepth: Di - best.going * (best.n - 1) };
}

export function buildStaircase({ W, D, H, t, fingerWidth, minFeature, holes = {}, scale = 24 }, params) {
  const P = { ...STAIRCASE_DEFAULTS, ...params };
  const Wi = W - 2 * t, Di = D - t, Hi = H - 2 * t;
  const parts = [], joints = [], lights = [], warnings = [];
  const link = (a, b, kind) => joints.push({ a, b, kind });

  const zTop = clamp(P.landingHeight, 0.25, 0.75) * Hi; // landing top above the floor
  if (Hi - zTop < HEADROOM || zTop - t < HEADROOM) {
    throw new Error(`The inside is only ${Hi.toFixed(0)} mm tall — a landing needs ${HEADROOM} mm of headroom above and below it. Use a taller shelf gap.`);
  }
  const sw = P.stairWidth > 0 ? clamp(P.stairWidth, 15, Wi * 0.6) : clamp(Wi * 0.32, 18, Wi * 0.6);
  // the stair starts at the open front and runs to the landing
  const plan = planStair({ zTop, Di, t, scale, minFeature, want: P.steps, landingDepth: P.landingDepth > 0 ? clamp(P.landingDepth, 30, Di * 0.6) : 0 });
  const { steps: n, rise, going } = plan;
  const dL = plan.landingDepth;

  // ---------------------------------------------------------------- stairs
  const stair = buildStairs({ steps: n, rise, going, width: sw, t, risers: !!P.risers, topLanding: true, origin: [t, 0, t] });
  parts.push(...stair.parts);
  joints.push(...stair.joints);
  link('stair-stringer-left', 'shell-left', 'flat');
  link('stair-stringer-left', 'shell-bottom', 'flat');
  link('stair-stringer-right', 'shell-bottom', 'flat');

  // --------------------------------------------------------------- landing
  const wallHoles = { ...holes };
  for (const f of ['left', 'right', 'back']) wallHoles[f] = [...(holes[f] || [])];
  const slot = (u0, u1, v0) => rectPoly(u0 - CLEAR, v0 - CLEAR, u1 - u0 + 2 * CLEAR, t + 2 * CLEAR);
  const sideTabs = profileTabs(dL, t, tabCount(dL));
  const backTabs = profileTabs(Wi, t, tabCount(Wi));
  const yL = Di - dL, zUnder = t + zTop - t; // landing front edge; underside (world z)
  parts.push({
    key: 'landing', name: 'Landing', group: 'Landing', role: 'landing', scores: [],
    polys: [panelOutline(Wi, dL, [profilePlain(Wi), sideTabs, backTabs, sideTabs])],
    plane: { o: [t, yL, t + zTop], U: [1, 0, 0], V: [0, 1, 0], n: [0, 0, 1] },
  });
  for (const s of tabsOf(sideTabs)) {
    wallHoles.left.push(slot(yL + s.a0, yL + s.a1, zUnder));
    wallHoles.right.push(slot(yL + s.a0, yL + s.a1, zUnder));
  }
  for (const s of tabsOf(backTabs)) wallHoles.back.push(slot(t + s.a0, t + s.a1, zUnder));
  for (const wall of ['left', 'right', 'back']) link('landing', `shell-${wall}`, 'slot');
  link('stair-stringer-left', 'landing', 'flat');
  link('stair-stringer-right', 'landing', 'flat');
  if (P.risers) link(`stair-riser-${n - 1}`, 'landing', 'flat');

  // ------------------------------------------------------------------ rail
  const railH = Math.min(18, (Hi - zTop) * 0.5);
  if (P.rail && railH >= 10) {
    const L = Wi - sw;
    const gapW = 4, post = 3, band = 3;
    const count = Math.floor((L - post) / (gapW + post));
    const start = (L - (count * (gapW + post) - post)) / 2; // centre the gaps
    const gaps = Array.from({ length: count }, (_, i) => rectPoly(start + i * (gapW + post), band, gapW, railH - 2 * band));
    parts.push({
      key: 'rail', name: 'Landing rail', group: 'Landing', role: 'rail', scores: [],
      polys: [rectPoly(0, 0, L, railH), ...gaps],
      plane: { o: [t + sw, yL, t + zTop], U: [1, 0, 0], V: [0, 0, 1], n: [0, -1, 0] },
    });
    link('rail', 'landing', 'flat');
  }

  // each straight back to the back wall: under the landing, and over it
  const xu = t + sw + (Wi - sw) / 2, zu = zUnder - 2, zo = Math.min(H - t - 3, t + zTop + 25);
  lights.push(
    wiredLight({ p: [xu, yL + dL / 2, zu], name: 'Under the landing', where: 'Under the landing', backHoles: wallHoles.back, via: [[xu, yL + dL / 2, under(zUnder)], [xu, Di, under(zUnder)]] }),
    wiredLight({ p: [W / 2, yL + dL / 2, zo], name: 'Over the landing', where: 'Landing', backHoles: wallHoles.back, via: [[W / 2, Di, zo]] }),
  );

  // ----------------------------------------------------------------- shell
  const shell = nookWalls({ W, D, H, t, fingerWidth, holes: wallHoles });
  parts.unshift(...shell.parts);
  joints.unshift(...shell.joints);

  const steps = [
    { group: 'Shell', text: 'Dry-fit the floor and back wall with one side wall — leave the roof off and check every slot is clear.' },
    { group: 'Landing', text: 'Push the landing\'s tabs into the slots in the back wall and the first side wall, then close up with the other side wall and glue the shell.' },
    { group: 'Stairs', text: `Build the stair on the bench: slot the ${n - 1} treads into one stringer, add the other stringer${P.risers ? ', then glue the risers in behind each step' : ''}. Keep it square.` },
    { group: 'Stairs', text: 'Glue the stair against the left wall, its foot at the open front and its top against the landing.' },
    ...(P.rail && railH >= 10 ? [{ group: 'Landing', text: 'Glue the rail along the landing edge, leaving the top of the stair open.' }] : []),
    { group: 'Shell', text: 'Add an LED under the landing and one above it, then glue the roof on.' },
  ];

  return { parts, joints, lights, steps, warnings, minFinger: shell.minFinger, staircase: { steps: n, rise, going, landing: { y: yL, depth: dL, top: t + zTop }, width: sw } };
}
