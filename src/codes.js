// Part codes, like a boxed kit's: every sheet gets a letter (A, B, …, Z, AA,
// …) and the parts on it are numbered in reading order, so "K5" is the fifth
// part on sheet K. People see codes; the app keeps using part ids inside
// (saved kits, undo, joints), and text built from ids ("#12") is turned into
// codes with codeText() where it is shown.

/** The letter for the i-th sheet (0-based): A–Z, then AA, AB, … */
export function sheetLetter(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * Give each sheet its letter and each placed part its code. Parts are
 * numbered row by row (a part starts a new row when its top is below the
 * bottom of the row's first part), left to right in a row. Sets
 * sheet.letter and part.code; returns a Map part id → code.
 */
export function assignCodes(sheets) {
  const codes = new Map();
  sheets.forEach((s, i) => {
    s.letter = sheetLetter(i);
    const order = [...s.placements].sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const pl of order) {
      const row = rows.find((r) => pl.y < r.bottom);
      if (row) row.items.push(pl); else rows.push({ bottom: pl.y + pl.h, items: [pl] });
    }
    let n = 0;
    for (const r of rows) for (const pl of r.items.sort((a, b) => a.x - b.x || a.y - b.y)) {
      pl.part.code = s.letter + ++n;
      codes.set(pl.part.id, pl.part.code);
    }
  });
  return codes;
}

/** What a person calls the part: its code, or "#id" for a part on no sheet (too big to cut). */
export const partCode = (part) => part?.code || `#${part?.id}`;

/** The code for a part id in this compile. */
export function codeOf(compiled, id) {
  const p = compiled?.parts?.find((x) => x.id === id);
  return p ? partCode(p) : `#${id}`;
}

const ID_REF = /(^|[^&\w#])#(\d{1,5})(?![\w])/g;

/** Text with every "#id" of a part in this compile replaced by its code. Colours (#a3c), entities (&#39;) and unknown ids are left alone. */
export function codeText(text, compiled) {
  if (typeof text !== 'string' || !text.includes('#')) return text;
  const byId = compiled?.codes instanceof Map ? compiled.codes : null;
  const find = (id) => (byId ? byId.get(id) : compiled?.parts?.find((p) => p.id === id)?.code);
  return text.replace(ID_REF, (m, pre, id) => {
    const code = find(Number(id));
    return code ? pre + code : m;
  });
}
