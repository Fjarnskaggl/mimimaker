// Making: fit-test coupons for calibrating board thickness, and cut-time
// estimates from path length, passes and speed.

import { strokeText } from './labels.js';
import { machineSettings } from './materials.js';
import { kerfOffset, LASER_COLORS } from './export/laser.js';

export const COUPON_STEPS = [-0.2, -0.1, 0, 0.1, 0.2];
const SLOT_DEPTH = 8, SLOT_PITCH = 14, END = 9, HEIGHT = 22;

/**
 * A comb with one slot per step around the material's nominal thickness.
 * Slots are notches in the top edge; push a scrap of the board into each and
 * the first one that holds without forcing is the true thickness.
 */
export function fitCoupon(material, { steps = COUPON_STEPS } = {}) {
  const t = material.thickness;
  const w = 2 * END + (steps.length - 1) * SLOT_PITCH, h = HEIGHT;
  const slots = steps.map((d, i) => ({ index: i + 1, x: END + i * SLOT_PITCH, width: Math.max(0.2, t + d), depth: SLOT_DEPTH }));
  // counter-clockwise: bottom edge, right edge, then the notched top edge right-to-left
  const pts = [[0, 0], [w, 0], [w, h]];
  for (const s of [...slots].reverse()) {
    const a = s.x + s.width / 2, b = s.x - s.width / 2;
    pts.push([a, h], [a, h - s.depth], [b, h - s.depth], [b, h]);
  }
  pts.push([0, h]);
  return { polys: [pts], slots, w, h };
}

const f = (v) => String(Math.round(v * 1000) / 1000);

const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * SVG of the coupon for `machine` (a Cricut when omitted). Cricut and
 * Silhouette: black cut outline, blue pen slot numbers. Laser: the laser
 * layers (red cut, black engraved numbers) with the cut kerf-compensated like
 * the laser cut files, so each slot comes out at the width it is labelled and
 * calibration measures the board, not the beam.
 */
export function couponSVG(material, machine) {
  const c = fitCoupon(material);
  const laser = machine?.family === 'laser';
  const kerf = laser ? machineSettings(material, machine).kerf || 0 : 0;
  const outline = laser ? kerfOffset(c.polys, kerf)[0] : c.polys[0];
  const xs = outline.map(([x]) => x), ys = outline.map(([, y]) => y);
  const x0 = Math.min(0, ...xs), y0 = Math.min(0, ...ys), x1 = Math.max(c.w, ...xs), y1 = Math.max(c.h, ...ys);
  const m = 5, W = x1 - x0 + 2 * m, H = y1 - y0 + 2 * m;
  const T = ([x, y]) => [x - x0 + m, m + y1 - y]; // y-up → SVG y-down
  const cut = 'M' + outline.map((p) => T(p).map(f).join(' ')).join('L') + 'Z';
  const numbers = c.slots.flatMap((s) => strokeText(String(s.index), s.x, c.h - s.depth - 5, 3.2))
    .map((seg) => 'M' + seg.map((p) => T(p).map(f).join(' ')).join('L')).join('');
  const slots = c.slots.map((s) => s.width.toFixed(2)).join(' / ');
  const title = `Fit test – ${xmlEsc(material.name)} (slots ${slots} mm${laser ? `, cut kerf-compensated for ${f(kerf)} mm kerf` : ''})`;
  const layers = laser
    ? `<g id="cut" fill="none" stroke="${LASER_COLORS.cut}" stroke-width="0.01"><path d="${cut}"/></g>
<g id="engrave" fill="none" stroke="${LASER_COLORS.engrave}" stroke-width="0.01" stroke-linecap="round"><path d="${numbers}"/></g>`
    : `<g id="cut" fill="none" stroke="#000000" stroke-width="0.25"><path d="${cut}"/></g>
<g id="draw" fill="none" stroke="#1e63c6" stroke-width="0.3" stroke-linecap="round"><path d="${numbers}"/></g>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}">
<title>${title}</title>
${layers}
</svg>
`;
}

/** A copy of the material with its thickness set from the snug slot. */
export function calibrate(material, slotWidth) {
  return { ...material, thickness: Math.round(slotWidth * 100) / 100, calibrated: true };
}

const perimeter = (poly) => poly.reduce((s, p, i) => {
  const q = poly[(i + 1) % poly.length];
  return s + Math.hypot(q[0] - p[0], q[1] - p[1]);
}, 0);
const segLength = (seg) => seg.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - seg[i][0], p[1] - seg[i][1]), 0);

/** Total cut and score path length of a part (mm). */
export function cutLength(part) {
  return {
    cut: part.polys.reduce((s, poly) => s + perimeter(poly), 0),
    score: (part.scores || []).reduce((s, seg) => s + segLength(seg), 0),
  };
}

const SCORE_SPEED = 60; // mm/s
const LOAD_MINUTES = 1; // loading, blade travel, unloading

// Silhouette Studio's speed dial (1–30) is roughly this many mm/s per step.
const SILHOUETTE_MM_PER_STEP = 10;

/** Rough minutes to cut one sheet on `machine` (a Cricut when omitted). */
export function estimateCutMinutes(sheet, machine) {
  const s = machineSettings(sheet.material, machine);
  const speed = s.family === 'silhouette' ? s.speed * SILHOUETTE_MM_PER_STEP : s.speed;
  const scoreSpeed = s.family === 'laser' ? speed : SCORE_SPEED;
  let seconds = 0;
  for (const pl of sheet.placements) {
    const { cut, score } = cutLength(pl.part);
    seconds += (cut * s.passes) / speed + score / scoreSpeed;
  }
  return LOAD_MINUTES + seconds / 60;
}

export function formatMinutes(min) {
  const m = Math.max(1, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
