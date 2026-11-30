// Alley shell: a book nook whose side walls become two rows of buildings
// facing a narrow street.
//
// Each side is a stack of facade layers standing off the shell wall on
// spacers. The gap behind the base layer is the light cavity: micro LEDs lie
// there and shine through the lit-window holes. Relief layers (one per
// building, inset a little more each layer) add depth, with window openings
// that grow a frame's width per layer so the windows read as deep reveals.
//
// Forced perspective: everything is drawn as if seen from the open front
// with the eye at `horizon`. At depth y the scale is s(y) = 1 / (1 + p·y/D),
// so buildings get shorter (length ∝ s), rooflines fall toward the horizon
// and windows shrink. A low skyline backdrop closes the far end.
//
// Facade coordinates: (y, v) with y the depth from the front and v the
// height above the floor. Left-side panels use them directly; right-side
// panels are mirrored so every drawn face points into the street.

import { nookWalls } from './nook.js';
import { WIRE_R, WIRE_KEEP } from './wire.js';
import { MIN_FEATURE } from '../box.js';
import { rectPoly, archPoly, ellipsePoly, cleanPolygon } from '../geometry.js';

export const ALLEY_DEFAULTS = {
  buildings: 3, layers: 2, cavity: 7, perspective: 0.6, horizon: 0.4,
  windowW: 8, windowH: 12, litRatio: 0.5, seed: 1, backdrop: true, backCavity: 6,
  reliefMaterial: 'bass08',
};

export const ALLEY_PARAMS = [
  { key: 'buildings', label: 'Buildings per side', type: 'int', min: 1, max: 6 },
  { key: 'layers', label: 'Facade layers', type: 'int', min: 1, max: 4 },
  { key: 'reliefMaterial', label: 'Relief layers cut from', type: 'material' },
  { key: 'cavity', label: 'Light cavity', type: 'num', min: 3, max: 15, step: 0.5, unit: 'mm' },
  { key: 'perspective', label: 'Forced perspective', type: 'num', min: 0.05, max: 1.5, step: 0.05 },
  { key: 'horizon', label: 'Eye height', type: 'num', min: 0.1, max: 0.6, step: 0.05 },
  { key: 'windowW', label: 'Window width (front)', type: 'num', min: 4, max: 20, step: 0.5, unit: 'mm' },
  { key: 'windowH', label: 'Window height (front)', type: 'num', min: 5, max: 30, step: 0.5, unit: 'mm' },
  { key: 'litRatio', label: 'Lit windows', type: 'num', min: 0, max: 1, step: 0.05 },
  { key: 'seed', label: 'Variation', type: 'int', min: 1, max: 9999 },
  { key: 'backdrop', label: 'Skyline backdrop', type: 'bool' },
  { key: 'backCavity', label: 'Backdrop cavity', type: 'num', min: 3, max: 15, step: 0.5, unit: 'mm' },
];

/** Relief layers step in by this much (mm) per layer… */
const INSET = 1;
/** …and their window openings grow by this much per layer. */
const FRAME = 1.2;
/** Board left around every hole, and between neighbouring holes (mm). */
const EDGE = 1.5, BRIDGE = 2;
/** Smallest hole the Knife Blade cuts cleanly (mm). */
const MIN_HOLE = 3;
/** Wire notch at the foot of each cavity spacer (mm): room round the 3 mm wire. */
const NOTCH_W = 4, NOTCH_H = 7;
/** The back wall above the skyline is painted as a pale sky; vellum behind a lit window glows warm. */
export const SKY = '#c9dcef', VELLUM = '#ffe2a8';
/** Vellum overlaps its window hole by this much (mm), and sits this far behind the board. */
const VELLUM_LAP = 0.8, VELLUM_BACK = 0.3;
/** Behind the front, a spacer is just a foot block and a head block (mm). */
const FOOT_H = NOTCH_H + 8, HEAD_H = 12;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || lo)));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)));

function windowPoly(win, grow = 0) {
  const x = win.u0 - grow, y = win.v0 - grow, w = win.w + 2 * grow, h = win.h + 2 * grow;
  return win.shape === 'arch' ? archPoly(x, y, w, h, w / 2, 12) : rectPoly(x, y, w, h);
}

const edgesOf = (poly) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]);

/**
 * Lay out a grid of windows on a building face whose roof runs linearly
 * from (a, roofA) to (b, roofB). `scaleAt(u)` gives the perspective scale,
 * `vAt(vTrue, s)` maps a true height to the drawn one. Returns windows
 * {u0, v0, w, h} that keep `side`/`roof` clearance and `bridge` spacing.
 */
function layoutWindows({ a, b, roofA, roofB, side, roof, bottom, bridge, winW, winH, scaleAt, vAt }) {
  const roofAt = (u) => roofA + ((roofB - roofA) * (u - a)) / (b - a);
  // clearance to a sloped roof is measured square to it
  const slope = (roofB - roofA) / (b - a);
  const roofGap = roof * Math.sqrt(1 + slope * slope);
  const end = b - side;
  const cols = [];
  let cur = a + side;
  for (;;) {
    const s = scaleAt(cur + (winW * scaleAt(cur)) / 2);
    const w = winW * s;
    if (cur + w > end + 1e-9) break;
    cols.push({ u0: cur, w, s });
    cur += w + Math.max(bridge, winW * 1.3 * s);
  }
  if (!cols.length) return { windows: [], skipped: 0 };
  // centre the columns on the face
  const shift = (end - (cols[cols.length - 1].u0 + cols[cols.length - 1].w)) / 2;
  const windows = [];
  let skipped = 0;
  for (const col of cols) {
    const u0 = col.u0 + shift;
    const h = winH * col.s;
    if (col.w < MIN_HOLE || h < MIN_HOLE) { skipped++; continue; }
    const top = Math.min(roofAt(u0), roofAt(u0 + col.w)) - roofGap;
    const pitch = winH * 2.1;
    let lastTop = -Infinity;
    for (let k = 0; ; k++) {
      const vc = vAt(pitch * (1.2 + k), col.s);
      const v0 = vc - h / 2;
      if (v0 + h > top + 1e-9) break;
      if (v0 < bottom || v0 < lastTop + bridge) continue;
      windows.push({ u0, v0, w: col.w, h });
      lastTop = v0 + h;
    }
  }
  return { windows, skipped };
}

export function buildAlley({ W, D, H, t, fingerWidth, minFeature = MIN_FEATURE.knife, holes = {}, materials, material }, params) {
  const P = { ...ALLEY_DEFAULTS, ...params };
  const nbWanted = clampInt(P.buildings, 1, 6);
  const layers = clampInt(P.layers, 1, 4);
  const c = clamp(P.cavity, 1, 40);
  const cb = clamp(P.backCavity, 1, 40);
  const persp = clamp(P.perspective, 0.01, 3);
  const litRatio = clamp(P.litRatio, 0, 1);
  const warnings = [];
  const Di = D - t, Hi = H - 2 * t;
  // relief layers may be cut from a thinner material (cuts much faster)
  let reliefMat = null;
  if (materials && layers > 1) {
    reliefMat = materials.find((m) => m.id === P.reliefMaterial && m.kind !== 'fabric') || null;
    if (!reliefMat) warnings.push({ level: 'warn', msg: `Relief layer material "${P.reliefMaterial}" isn't in this kit, so the relief layers are cut from the shell board.` });
  }
  const tr = reliefMat ? reliefMat.thickness : t;
  const sx0 = t + c + t + (layers - 1) * tr, sx1 = W - sx0;
  const street = sx1 - sx0;
  if (street <= 0) {
    throw new Error(`The facades don't fit across the ${W.toFixed(0)} mm shell: their walls, light cavities and layers take ${(2 * sx0).toFixed(1)} mm, leaving no street between them — make the shelf gap wider, or use fewer layers or a thinner light cavity.`);
  }
  if (street < 20) {
    throw new Error(`The street between the facades is only ${street.toFixed(1)} mm wide (it needs 20 mm) — make the shelf gap wider, or use fewer layers or a thinner light cavity.`);
  }
  if (c < 4) warnings.push({ level: 'warn', msg: `The light cavity is only ${c} mm deep — micro LEDs need about 4 mm behind the facade.` });

  const rng = mulberry32(P.seed);
  const Vz = clamp(P.horizon, 0.1, 0.6) * Hi;
  const sAt = (y) => 1 / (1 + (persp * y) / Di);
  const vAt = (vTrue, s) => Vz + (vTrue - Vz) * s;
  const backdrop = !!P.backdrop;
  const Lv = backdrop ? Di - cb - t : Di; // facade length seen from the front

  // margins that leave room for every relief layer's inset and frame
  const relief = layers - 1;
  const grow = relief * (INSET + FRAME);
  const sideGap = t + EDGE + grow + 0.5;
  const roofGap = EDGE + grow + 0.5;
  const bridge = BRIDGE + 2 * FRAME * relief;

  // building lengths shrink geometrically with depth, ending at Lv
  const lengthsFor = (n) => {
    const r = Math.pow(sAt(Lv), 1 / n);
    const w = Array.from({ length: n }, (_, j) => Math.pow(r, j));
    const sum = w.reduce((a, b) => a + b, 0);
    return w.map((x) => (Lv * x) / sum);
  };
  // each building must hold its cavity spacers (one at the front, one t thick
  // between buildings, one at the back wall: so 1.5 t for the first, t for the
  // rest, 1.5 t for the last when there's no backdrop) and stay longer than its
  // relief layers' insets. A shallow gap gets as many buildings as fit.
  const minRelief = 2 * INSET * relief + 2;
  const fits = (lens) => lens.every((L, j) => L >= Math.max(minRelief,
    (j === 0 ? 1.5 * t : t) + 0.5, !backdrop && j === lens.length - 1 ? 1.5 * t + 0.5 : 0));
  let nb = nbWanted;
  while (nb > 1 && !fits(lengthsFor(nb))) nb--;
  if (!(Lv > 0) || !fits(lengthsFor(nb))) {
    throw new Error(`The alley is only ${Math.max(0, Lv).toFixed(1)} mm deep in front of the backdrop — too shallow for a building with ${layers} layer${layers === 1 ? '' : 's'}. Make the shelf gap deeper, or use a smaller backdrop cavity, fewer layers or no backdrop.`);
  }
  if (nb < nbWanted) warnings.push({ level: 'warn', msg: `Only ${nb} building${nb === 1 ? '' : 's'} per side fit in this depth (you asked for ${nbWanted}) — make the shelf gap deeper for more.` });
  const lens = lengthsFor(nb);

  const parts = [], lights = [], steps = [], joints = [];
  const decals = []; // painted and papered surfaces the 3D view shows; nothing to cut
  const glue = (a, b) => joints.push({ a, b, kind: 'flat' });
  const buildings = [];
  const groupOf = { left: 'Left facade', right: 'Right facade' };
  let skippedTotal = 0;
  const backHoles = [];
  // in the spacers' floor notches, with a cuttable strip of back wall between
  // its exit hole and the floor joint
  const wireZ = t + WIRE_KEEP + WIRE_R;
  const wireHole = (x) => ellipsePoly(x, wireZ, WIRE_R, WIRE_R, 16);
  // an LED's wire: down to the floor channel, along it to the back wall, out
  // of the hole at x (square runs, so the lead length is honest)
  const wire = (p, x) => {
    const path = [p, [p[0], p[1], wireZ]];
    if (Math.abs(p[0] - x) > 1e-9) path.push([x, p[1], wireZ]);
    path.push([x, Di, wireZ]);
    return { path, exit: [x, wireZ] };
  };

  for (const side of ['left', 'right']) {
    const blds = [];
    let y = 0;
    for (let j = 0; j < nb; j++) {
      const y0 = y, y1 = j === nb - 1 ? Lv : y + lens[j];
      y = y1;
      const R = Hi * (0.72 + 0.25 * rng());
      const shape = rng() < 0.5 ? 'rect' : 'arch';
      const roofFront = vAt(R, sAt(y0)), roofBack = vAt(R, sAt(y1));
      const { windows, skipped } = layoutWindows({
        a: y0, b: y1, roofA: roofFront, roofB: roofBack, side: sideGap, roof: roofGap,
        bottom: EDGE + grow + 0.5, bridge, winW: P.windowW, winH: P.windowH, scaleAt: sAt, vAt,
      });
      skippedTotal += skipped;
      blds.push({
        id: `${side}-${j}`, side, index: j, y0, y1, roofFront, roofBack, shape,
        windows: windows.map((w) => ({
          ...w, shape, lit: rng() < litRatio,
          y: w.u0 + w.w / 2, z: t + w.v0 + w.h / 2,
        })),
      });
    }
    buildings.push(...blds);
    const roofAt = (b, yy) => b.roofFront + ((b.roofBack - b.roofFront) * (yy - b.y0)) / (b.y1 - b.y0);

    // map facade (y, v) polygons onto this side's panels
    const mirror = side === 'right';
    const toPanel = (poly) => (mirror ? poly.map(([yy, v]) => [Di - yy, v]).reverse() : poly);
    const facePlane = (L) => {
      const x = t + c + t + L * tr; // visible face of layer L (base is shell board, reliefs are tr thick)
      return mirror
        ? { o: [W - x, Di, t], U: [0, -1, 0], V: [0, 0, 1], n: [-1, 0, 0] }
        : { o: [x, 0, t], U: [0, 1, 0], V: [0, 0, 1], n: [1, 0, 0] };
    };
    const group = groupOf[side];
    const sideName = side === 'left' ? 'Left' : 'Right';

    // base layer: one panel the full depth, roofline stepping per building
    const last = blds[nb - 1];
    // a step between rooflines lower than the cutter's smallest clean feature
    // can't be cut cleanly: the lower roof rises to meet the higher one
    // instead (by less than that; the relief layers stay below the base)
    const outline = [[0, 0], [Di, 0], [Di, last.roofBack]];
    for (let j = nb - 1; j >= 0; j--) {
      const back = [blds[j].y1, blds[j].roofBack], front = [blds[j].y0, blds[j].roofFront];
      const stepUp = j < nb - 1 ? blds[j + 1].roofFront - back[1] : 0; // the next building's roof above this one's
      const stepDown = j > 0 ? blds[j - 1].roofBack - front[1] : 0; // the previous building's roof above this one's
      if (!(stepUp > 0 && stepUp < minFeature)) outline.push(back);
      if (!(stepDown > 0 && stepDown < minFeature)) outline.push(front);
    }
    const wins = blds.flatMap((b) => b.windows);
    const baseHoles = wins.filter((w) => w.lit).map((w) => toPanel(windowPoly(w)));
    // vellum glued behind each lit window, in the light cavity
    const behind = facePlane(0);
    behind.o = behind.o.map((v, i) => v - behind.n[i] * (t + VELLUM_BACK));
    for (const w of wins.filter((q) => q.lit)) decals.push({ kind: 'diffuser', side, polys: [toPanel(windowPoly(w, VELLUM_LAP))], plane: behind, color: VELLUM });
    // unlit windows are drawn (pen) on the front-most layer, where they're seen
    const drawn = (list) => list.filter((w) => !w.lit).flatMap((w) => edgesOf(toPanel(windowPoly(w))));
    const baseScores = layers === 1 ? drawn(wins) : [];
    parts.push({
      key: `${side}-base`, name: `${sideName} facade`, group, role: 'layer', side, layer: 0,
      polys: [toPanel(cleanPolygon(outline)), ...baseHoles], scores: baseScores, plane: facePlane(0),
    });
    glue(`${side}-base`, 'shell-bottom');

    // relief layers: one panel per building per layer
    for (let L = 1; L < layers; L++) {
      for (const b of blds) {
        const ya = b.y0 + L * INSET, yb = b.y1 - L * INSET;
        const poly = [[ya, 0], [yb, 0], [yb, roofAt(b, yb) - L * INSET], [ya, roofAt(b, ya) - L * INSET]];
        parts.push({
          key: `${side}-relief${L}-${b.index}`, name: `${sideName} relief ${L} · building ${b.index + 1}`, group,
          role: 'layer', side, layer: L, building: b.id,
          ...(reliefMat ? { material: reliefMat.id, thickness: tr } : {}),
          // light only needs to pass the lit windows; the rest of the relief stays whole
          polys: [toPanel(poly), ...b.windows.filter((w) => w.lit).map((w) => toPanel(windowPoly(w, L * FRAME)))],
          scores: L === layers - 1 ? drawn(b.windows) : [], plane: facePlane(L),
        });
        glue(`${side}-relief${L}-${b.index}`, L === 1 ? `${side}-base` : `${side}-relief${L - 1}-${b.index}`);
      }
    }

    // cavity spacers: at the front, between buildings and at the back wall
    const spacerYs = [0, ...blds.slice(0, -1).map((b) => b.y1 - t / 2), Di - t];
    const baseTop = (yy) => {
      const b = blds.find((q) => yy <= q.y1 + 1e-9) || last;
      return yy > Lv ? last.roofBack : roofAt(b, Math.min(yy, b.y1));
    };
    // the wire notch is open on the facade side, leaving one leg against the
    // wall: c − NOTCH_W wide (the cutter's minimum at the default cavity)
    // rather than two legs half that
    // (as wide as NOTCH_W where the cavity leaves the leg that much; a shallow cavity's notch is just the wire's width)
    const nw = c - minFeature >= 2 * WIRE_R ? Math.min(NOTCH_W, c - minFeature) : 2 * WIRE_R;
    const notch = c - nw >= 2;
    const a = c - nw;
    const foot = (h) => (!notch ? rectPoly(0, 0, c, h)
      : side === 'left' // spacer u runs +x: the facade is at u = c on the left, u = 0 on the right
        ? [[0, 0], [a, 0], [a, NOTCH_H], [c, NOTCH_H], [c, h], [0, h]]
        : [[0, NOTCH_H], [nw, NOTCH_H], [nw, 0], [c, 0], [c, h], [0, h]]);
    // the wire runs along the floor in the notches, out of the back wall behind them
    const wireOff = notch ? c - nw / 2 : c / 2;
    const x = side === 'left' ? t : W - t - c;
    const plane = (ys) => ({ o: [x, ys, t], U: [1, 0, 0], V: [0, 0, 1], n: [0, -1, 0] });
    spacerYs.forEach((ys, k) => {
      const hs = Math.min(baseTop(ys), baseTop(ys + t)) - 1;
      const last = k === spacerYs.length - 1;
      // the front spacer closes the light cavity, so it runs full height; the
      // others only hold the facade off the wall: a block at the foot (wire
      // notch) and one under the roofline, unless the facade is too short to split
      const blocks = k === 0 || hs < FOOT_H + HEAD_H + 10
        ? [{ kind: 'full', poly: foot(hs) }]
        : [{ kind: 'foot', poly: foot(FOOT_H) }, { kind: 'head', poly: rectPoly(0, hs - HEAD_H, c, HEAD_H) }];
      for (const bl of blocks) {
        const key = bl.kind === 'head' ? `${side}-spacer${k}-head` : `${side}-spacer${k}`;
        const label = bl.kind === 'full' ? '' : bl.kind === 'foot' ? ' foot' : ' head';
        parts.push({
          key, name: `${sideName} spacer ${k + 1}${label}`, group, role: 'spacer', side, spacer: bl.kind,
          polys: [bl.poly], scores: [], plane: plane(ys),
        });
        glue(key, `shell-${side}`);
        glue(key, `${side}-base`);
        if (bl.kind !== 'head') glue(key, 'shell-bottom');
        if (last) glue(key, 'shell-back');
      }
    });
    const wx = side === 'left' ? t + wireOff : W - t - wireOff;
    backHoles.push(wireHole(wx));

    // one LED in the cavity behind each building with lit windows, over its
    // wire's notch so the wire drops straight into it
    const cx = wx;
    for (const b of blds) {
      const lit = b.windows.filter((w) => w.lit);
      if (!lit.length) continue;
      const mean = (f) => lit.reduce((s, w) => s + f(w), 0) / lit.length;
      const p = [cx, mean((w) => w.y), mean((w) => w.z)];
      lights.push({ building: b.id, side, p, color: 'warm', name: `${side === 'left' ? 'Left' : 'Right'} building ${b.index + 1}`, where: `${side === 'left' ? 'Left' : 'Right'} cavity`, wire: wire(p, cx) });
    }
  }

  // ------------------------------------------------------------- backdrop
  let back = null;
  if (backdrop) {
    // the backdrop spans from base facade to base facade: the relief layers
    // stop short of the back, so starting it at the street would leave a slit
    const bx0 = t + c + t, span = W - 2 * bx0;
    const s = sAt(Di) * 0.8;
    const k = span > 60 ? 3 : 2;
    const cuts = [0];
    for (let i = 1; i < k; i++) cuts.push((span * (i + (rng() - 0.5) * 0.4)) / k);
    cuts.push(span);
    const blocks = [];
    for (let i = 0; i < k; i++) {
      const R = Hi * (0.65 + 0.3 * rng());
      const roof = Math.min(vAt(R, s), Hi);
      const shape = rng() < 0.5 ? 'rect' : 'arch';
      const { windows, skipped } = layoutWindows({
        a: cuts[i], b: cuts[i + 1], roofA: roof, roofB: roof,
        side: (i === 0 || i === k - 1 ? t : 0) + EDGE + 0.5, roof: EDGE + 0.5, bottom: EDGE + 0.5,
        bridge: BRIDGE, winW: P.windowW, winH: P.windowH, scaleAt: () => s, vAt,
      });
      skippedTotal += skipped;
      blocks.push({ u0: cuts[i], u1: cuts[i + 1], roof, windows: windows.map((w) => ({ ...w, shape, lit: rng() < litRatio })) });
    }
    // keep windows clear of the steps between blocks
    for (let i = 0; i < k; i++) {
      blocks[i].windows = blocks[i].windows.filter((w) => w.u0 >= blocks[i].u0 + EDGE + 0.5 && w.u0 + w.w <= blocks[i].u1 - EDGE - 0.5);
    }
    const outline = [[0, 0], [span, 0]];
    for (let i = k - 1; i >= 0; i--) outline.push([blocks[i].u1, blocks[i].roof], [blocks[i].u0, blocks[i].roof]);
    const wins = blocks.flatMap((bk) => bk.windows);
    const y0 = Di - cb - t;
    parts.push({
      key: 'backdrop', name: 'Skyline backdrop', group: 'Backdrop', role: 'backdrop', paint: 'slate', // a dark silhouette against the pale sky
      polys: [cleanPolygon(outline), ...wins.filter((w) => w.lit).map((w) => windowPoly(w))],
      scores: wins.filter((w) => !w.lit).flatMap((w) => edgesOf(windowPoly(w))),
      plane: { o: [bx0, y0, t], U: [1, 0, 0], V: [0, 0, 1], n: [0, -1, 0] },
    });
    // vellum behind its lit windows, and the back wall above it painted as sky
    for (const w of wins.filter((q) => q.lit)) {
      decals.push({ kind: 'diffuser', side: 'back', polys: [windowPoly(w, VELLUM_LAP)], plane: { o: [bx0, y0 + t + VELLUM_BACK, t], U: [1, 0, 0], V: [0, 0, 1], n: [0, -1, 0] }, color: VELLUM });
    }
    decals.push({ kind: 'sky', polys: [rectPoly(0, 0, span, Hi)], plane: { o: [bx0, Di - 0.1, t], U: [1, 0, 0], V: [0, 0, 1], n: [0, -1, 0] }, color: SKY });
    const hb = Math.min(blocks[0].roof, blocks[k - 1].roof) - 1;
    parts.push(
      { key: 'backdrop-spacer0', name: 'Backdrop spacer 1', group: 'Backdrop', role: 'spacer', side: 'back', polys: [rectPoly(0, 0, cb, hb)], scores: [],
        plane: { o: [bx0 + t, Di - cb, t], U: [0, 1, 0], V: [0, 0, 1], n: [1, 0, 0] } },
      { key: 'backdrop-spacer1', name: 'Backdrop spacer 2', group: 'Backdrop', role: 'spacer', side: 'back', polys: [rectPoly(0, 0, cb, hb)], scores: [],
        plane: { o: [W - bx0 - t, Di, t], U: [0, -1, 0], V: [0, 0, 1], n: [-1, 0, 0] } },
    );
    glue('backdrop', 'shell-bottom');
    for (const key of ['backdrop-spacer0', 'backdrop-spacer1']) {
      glue(key, 'shell-back');
      glue(key, 'backdrop');
      glue(key, 'shell-bottom');
    }
    backHoles.push(wireHole(W / 2));
    const lit = wins.filter((w) => w.lit);
    if (lit.length) {
      const mean = (f) => lit.reduce((sum, w) => sum + f(w), 0) / lit.length;
      const p = [bx0 + mean((w) => w.u0 + w.w / 2), Di - cb / 2, t + mean((w) => w.v0 + w.h / 2)];
      lights.push({ building: 'backdrop', side: 'back', p, color: 'warm', name: 'Backdrop', where: 'Backdrop cavity', wire: wire(p, W / 2) });
    }
    back = { blocks, y: y0, cavity: cb, x0: bx0, x1: W - bx0 };
  }

  // ---------------------------------------------------------------- shell
  const shell = nookWalls({ W, D, H, t, fingerWidth, holes: { ...holes, back: [...(holes.back || []), ...backHoles] } });
  parts.unshift(...shell.parts);
  joints.unshift(...shell.joints);

  if (skippedTotal) {
    warnings.push({ level: 'info', msg: `${skippedTotal} window column${skippedTotal > 1 ? 's were' : ' was'} too small to cut at the back of the alley and left out — raise the window size or lower the perspective.` });
  }

  const ids = (pred) => parts.filter(pred).map((p) => p.key);
  steps.push(
    { group: 'Shell', text: 'Dry-fit the floor, back wall and both side walls — the fingers only go together one way — then glue them, checking the corners are square. Leave the roof off until the lights work.' },
    { group: 'Shell', text: 'The small holes low in the back wall are for the LED wires: one behind each facade cavity and one behind the backdrop.' },
  );
  for (const side of ['left', 'right']) {
    const group = groupOf[side];
    steps.push(
      { group, text: `Glue the ${side} spacers upright against the ${side} wall (${ids((p) => p.side === side && p.role === 'spacer').length} pieces): the tall one flush with the front edge, then at each mark a foot block on the floor, notch down, with its head block just under the roofline above it; the last pair goes against the back wall. The notches make a wire channel along the floor.` },
      { group, text: `Lay one micro LED in the ${side} cavity behind each building with lit windows (the 3D view shows where), feed the wires along the channel and out of the back wall. Glue vellum or tracing paper behind the base facade's window holes to diffuse the light.` },
      { group, text: layers > 1
        ? `Glue the ${side} base facade onto the spacers, then stack the relief layers on it building by building, matching each window frame to its window.`
        : `Glue the ${side} base facade onto the spacers.` },
    );
  }
  if (back) {
    steps.push({ group: 'Backdrop', text: 'Glue the two backdrop spacers against the back wall at the ends of the street, add its LED and vellum, then glue the skyline backdrop to the spacers.' });
  }
  steps.push({ group: 'Shell', text: 'Test the lights, then glue the roof on. Paint the back wall above the skyline as sky.' });

  return {
    parts, joints, lights, steps, warnings, decals, minFinger: shell.minFinger,
    alley: { layers, cavity: c, horizon: Vz, street: { x0: sx0, x1: sx1 }, buildings, backdrop: back },
  };
}
