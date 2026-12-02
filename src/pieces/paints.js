// Paints: colours a part of a piece is finished in after cutting, whatever
// sheet it is cut from (leaves green, a menu board black, book covers in
// cloth colours). A component names one with `paint` (an expression giving a
// key below); the 3D views show the paint, and the steps say to colour it.
//
// Kept to muted, crafty colours, as if mixed from a small paint box.

export const PAINTS = {
  leaf: { hex: '#5e8a3a', name: 'leaf green' },
  fern: { hex: '#3f6a34', name: 'dark green' },
  black: { hex: '#27241f', name: 'chalkboard black' },
  screen: { hex: '#1f2427', name: 'screen black' },
  white: { hex: '#f2efe8', name: 'porcelain white' },
  linen: { hex: '#ebe3d3', name: 'linen white' },
  mirror: { hex: '#c3ced3', name: 'mirror silver' },
  steel: { hex: '#9a9f9f', name: 'steel grey' },
  brass: { hex: '#b8924a', name: 'brass' },
  sponge: { hex: '#efdcb4', name: 'sponge cream' },
  icing: { hex: '#e8a7ad', name: 'icing pink' },
  crust: { hex: '#c68a48', name: 'crust brown' },
  oxblood: { hex: '#8a3a31', name: 'oxblood red' },
  navy: { hex: '#34466a', name: 'navy blue' },
  bottle: { hex: '#3d5e48', name: 'bottle green' },
  ochre: { hex: '#c28c3a', name: 'ochre' },
  plum: { hex: '#6b4160', name: 'plum' },
  teal: { hex: '#2f6869', name: 'teal' },
  tan: { hex: '#b98d62', name: 'tan' },
  slate: { hex: '#55607a', name: 'slate blue' },
  print: { hex: '#7f9c93', name: 'a printed picture' },
};

/** Book cloth colours, picked from by hash() so a row of books varies. */
export const BOOK_PAINTS = ['oxblood', 'navy', 'bottle', 'ochre', 'plum', 'teal', 'tan', 'linen'];

/** An expression picking one of BOOK_PAINTS from a number u in [0, 1). */
export const pickBook = (u) => BOOK_PAINTS.slice(0, -1).reduceRight(
  (rest, key, i) => `${u} < ${((i + 1) / BOOK_PAINTS.length).toFixed(4)} ? '${key}' : ${rest}`,
  `'${BOOK_PAINTS.at(-1)}'`,
);

/** Paints the print sheet can print instead (a picture, a screen, brass): the texture each prints as. Card parts only. */
export const PRINTED_PAINTS = { print: 'picture', screen: 'screen', brass: 'brass' };
