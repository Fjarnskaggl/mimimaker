// Kit material cost: sheets used per material × that material's price per
// sheet. Other modules (the bill of materials, the README) read this shape:
//
//   { currency, total, lines: [{ id, name, sheets, pricePerSheet, cost, unpriced }] }
//
// A started sheet counts as a whole sheet: you buy sheets, not square mm.
// A machine with a smaller mat than the board (the Cricut Joy) cuts the board
// into mat-sized pieces first: `sheets` counts those pieces, `perBoard` how
// many come from one board, and `boards` (what is bought, and priced) is
// sheets ÷ perBoard rounded up.

import { withMaterialDefaults } from '../materials.js';

/** How many w × h pieces one W × H board gives, either way round (at least 1). */
export function piecesPerBoard([W, H] = [], w, h) {
  if (!(W > 0 && H > 0 && w > 0 && h > 0)) return 1;
  const fit = (a, b) => Math.floor(W / a + 1e-9) * Math.floor(H / b + 1e-9);
  return Math.max(1, fit(w, h), fit(h, w));
}

export function kitMaterialCost(sheets, { currency = '$' } = {}) {
  const byId = new Map();
  for (const s of sheets) {
    const m = withMaterialDefaults(s.material);
    const line = byId.get(m.id) || {
      id: m.id, name: m.name, sheets: 0, boards: 0, perBoard: piecesPerBoard(m.sheet, s.w, s.h), piece: [s.w, s.h],
      pricePerSheet: m.price, cost: 0, unpriced: !(m.price > 0),
    };
    line.sheets += 1;
    line.boards = Math.ceil(line.sheets / line.perBoard);
    line.cost = Math.round(line.boards * line.pricePerSheet * 100) / 100;
    byId.set(m.id, line);
  }
  const lines = [...byId.values()];
  const total = Math.round(lines.reduce((t, l) => t + l.cost, 0) * 100) / 100;
  return { currency, total, lines };
}
