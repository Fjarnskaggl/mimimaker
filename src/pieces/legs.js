// Four legs under a top, and the apron rails between them: shared by the
// table, desk, bench, chair and bed. Plain JSON builders, so the pieces stay
// data. Legs are laminated square posts a whole number of layers thick (so a
// stack is exactly its size), never narrower than the cutter's smallest strip.

/** `let` names: lw (leg width), li (inset from the corners). W and D are the area the legs stand under. */
export const legLets = (W = 'w', D = 'd', inset = 0.02, top = null) => ({
  lw: `ceil(max(mf, min(${W}, ${D}) * 0.06) / t - 0.01) * t`,
  li: `min(${W}, ${D}) * ${inset}`,
  // room for four legs with a cuttable gap between each pair, and legs at
  // least as tall as they are wide (a shorter post would laminate
  // across its height); otherwise the piece keeps solid ends instead
  fits: `min(${W}, ${D}) - 2 * li - 2 * lw >= mf${top ? ` && (${top}) > lw * 1.05` : ''}`,
});

/** Four legs from the floor up to z = top, in the W × D area from (x0, y0). */
export const legParts = (top, W = 'w', D = 'd', x0 = 0, y0 = 0) => [{
  repeat: 4, as: 'leg', each: {
    kind: 'box', name: 'Leg {leg + 1}', when: 'fits', size: ['lw', 'lw', top], faces: 'all', solid: true,
    at: [`leg % 2 == 1 ? ${x0} + ${W} - li - lw : ${x0} + li`, `leg >= 2 ? ${y0} + ${D} - li - lw : ${y0} + li`, 0],
  },
}];

/** Apron rails ah tall under z = top, between the legs, centred on them (each left out when too short to cut). */
export const apronParts = (top, ah, W = 'w', D = 'd') => [
  {
    repeat: 2, as: 'ap', each: {
      kind: 'flat', name: "{ap == 0 ? 'Front' : 'Back'} apron", when: `fits && ${W} - 2 * li - 2 * lw >= mf`,
      plane: { upright: { x: 'li + lw', y: `ap == 0 ? li + (lw - t) / 2 : ${D} - li - (lw + t) / 2`, z: `${top} - ${ah}` } },
      polys: [{ rect: [0, 0, `${W} - 2 * li - 2 * lw`, ah] }],
    },
  },
  {
    repeat: 2, as: 'ap', each: {
      kind: 'flat', name: "{ap == 0 ? 'Left' : 'Right'} apron", when: `fits && ${D} - 2 * li - 2 * lw >= mf`,
      plane: { custom: { o: [`ap == 0 ? li + (lw - t) / 2 : ${W} - li - (lw + t) / 2`, 'li + lw', `${top} - ${ah}`], U: [0, 1, 0], V: [0, 0, 1], n: [-1, 0, 0] } },
      polys: [{ rect: [0, 0, `${D} - 2 * li - 2 * lw`, ah] }],
    },
  },
];
