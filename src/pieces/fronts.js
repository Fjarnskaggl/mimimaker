// Handles on drawer and door fronts: small paper pulls, painted brass, glued
// on the front of a box. Plain JSON builders, so pieces stay data.
//
// Drawers get a bar across the middle of each drawer; doors a short upright
// bar beside the edge where they meet the next door (a single door, or the
// last of an odd row, by its right-hand edge). A front too small for a
// handle the cutter can make gets none.

/**
 * Handle flats for a front `W` × `H` whose lower-left corner is at (x0, y0)
 * in the piece (front face at depth y0). style/count/W/H/x0/y0 are expressions.
 */
export const handleParts = ({ style, count, W: w0 = 'w', H: h0 = 'h', x0 = 0, y0 = 0, when = null }) => {
  const W = `(${w0})`, H = `(${h0})`;
  return [{
  repeat: count, as: 'hk',
  let: {
    hn: `max(1, ${count})`, hfw: `${W} / max(1, ${count})`,
    hm: `max(mf, ${W} / max(1, ${count}) * 0.08)`,
    hlong: `max(3 * mf, min(${W} * 0.25, (${H} - 2 * t) / max(1, ${count}) * 0.9, 12 * mf))`,
    hvert: `max(3 * mf, min(${H} * 0.14, 12 * mf))`,
    hdz: `t + (hk + 0.5) * (${H} - 2 * t) / max(1, ${count})`,
    hdx: `hk % 2 == 0 ? (hk + 1) * ${W} / max(1, ${count}) - hm - mf : hk * ${W} / max(1, ${count}) + hm`,
  },
  each: {
    kind: 'flat', name: 'Handle {hk + 1}', material: 'paper', paint: "'brass'",
    when: `${when ? `(${when}) && ` : ''}(${style} == 'drawers' && hlong + 2 * mf <= ${W} && (${H} - 2 * t) / max(1, ${count}) >= 2 * mf || ${style} == 'doors' && hfw >= 2 * hm + 2 * mf && hvert + 2 * t <= ${H})`,
    plane: { upright: { x: x0, y: y0 } },
    polys: [
      { when: `${style} == 'drawers'`, rect: [`(${W} - hlong) / 2`, 'hdz - mf / 2', 'hlong', 'mf'] },
      { when: `${style} == 'doors'`, rect: ['hdx', `${H} * 0.55 - hvert / 2`, 'mf', 'hvert'] },
    ],
  },
}];
};
