// Part codes, like a boxed kit's: every sheet gets a letter (A, B, …, Z, AA,
// …) and the parts on it are numbered in reading order, so "K5" is the fifth
// part on sheet K. People see codes; the app keeps using part ids inside
// (saved kits, undo, joints), and text built from ids ("#12") is turned into
// codes with codeText() where it is shown.

import { relabel } from './labels.js';

/**
 * Sheet letters. I, O, S and Z are left out: drawn by a pen in single
 * strokes they read as 1, 0, 5 and 2, and a code must never look like a number.
 */
export const LETTERS = 'ABCDEFGHJKLMNPQRTUVWXY';

/** The letter for the i-th sheet (0-based): A–Y, then AA, AB, … */
export function sheetLetter(i) {
  const n = LETTERS.length;
  let s = '';
  for (let k = i + 1; k > 0; k = Math.floor((k - 1) / n)) s = LETTERS[(k - 1) % n] + s;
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
    // rows: a part joins the current row while its top is above the bottom of
    // the row's shortest part, so one tall part doesn't swallow the sheet
    const rows = [];
    for (const pl of [...s.placements].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const row = rows[rows.length - 1];
      if (row && pl.y < row.bottom) { row.items.push(pl); row.bottom = Math.min(row.bottom, pl.y + pl.h); } else rows.push({ bottom: pl.y + pl.h, items: [pl] });
    }
    let n = 0;
    for (const r of rows) for (const pl of r.items.sort((a, b) => a.x - b.x || a.y - b.y)) {
      pl.part.code = s.letter + ++n;
      codes.set(pl.part.id, pl.part.code);
    }
  });
  return codes;
}

/**
 * (Re)code a compiled kit from its current sheets: after compileKit lays
 * them out, and again when true-shape nesting swaps better ones in. Sets
 * compiled.codes, each part's code and label (sized for the code; when the
 * code can't fit, its number alone, since the sheet gives the letter), and
 * turns the "#id" text kept in warnings and group steps into codes.
 */
export function codeParts(compiled) {
  for (const p of compiled.parts) delete p.code;
  compiled.codes = assignCodes(compiled.sheets);
  for (const p of compiled.parts) {
    p.idLabel ||= p.label; // the spot partLabel found for the id: the code is sized from it
    if (!p.code) { p.label = p.idLabel; continue; }
    const lab = relabel(p, p.idLabel, p.code);
    const num = p.code.replace(/^[A-Z]+/, '');
    const short = lab.fits === false ? relabel(p, p.idLabel, num) : null;
    p.label = short && short.fits !== false ? { ...short, text: num } : lab;
  }
  // the print sheet takes the next letter; what is only printed (book spines) is numbered on it
  compiled.printLetter = sheetLetter((compiled.sheets || []).length);
  (compiled.prints || []).forEach((pr, i) => { pr.code = `${compiled.printLetter}${i + 1}`; });
  for (const w of compiled.warnings || []) { w.rawMsg ??= w.msg; w.msg = codeText(w.rawMsg, compiled); }
  for (const g of compiled.groups || []) { g.rawSteps ??= g.steps; g.steps = g.rawSteps.map((t) => codeText(t, compiled)); }
  return compiled.codes;
}

/** The text a pen draws on the part: its code, or its number when only that fits. */
export const labelText = (part) => part.label?.text || part.code || String(part.id);

/** What a person calls the part: its code, or "#id" for a part on no sheet (too big to cut). */
export const partCode = (part) => part?.code || `#${part?.id}`;

/** The code for a part id in this compile. */
export function codeOf(compiled, id) {
  const code = compiled?.codes instanceof Map ? compiled.codes.get(id) : compiled?.parts?.find((x) => x.id === id)?.code;
  return code || `#${id}`;
}

/**
 * The names a person gave things in `kit` that hold a "#1" of their own
 * ("Crate #2"), longest first: codeText leaves those as they are.
 */
export function hashNames(kit) {
  const names = [...(kit.customPieces || []).map((c) => c.label), ...(kit.items || []).map((it) => it.name), ...(kit.lighting?.leds || []).map((l) => l.name)];
  return [...new Set(names.filter((n) => typeof n === 'string' && /#\d/.test(n) && !/^\s*#\d+\s*$/.test(n)))].sort((a, b) => b.length - a.length);
}

const ID_REF = /(^|[^&\w#])#(\d{1,5})(?![\w])/g;

/** Text with every "#id" of a part in this compile replaced by its code. Colours (#a3c), entities (&#39;) and unknown ids are left alone. */
export function codeText(text, compiled) {
  if (typeof text !== 'string' || !text.includes('#')) return text;
  const byId = compiled?.codes instanceof Map ? compiled.codes : null;
  const find = (id) => (byId ? byId.get(id) : compiled?.parts?.find((p) => p.id === id)?.code);
  const names = compiled?.hashNames || [];
  const swap = (s) => s.replace(ID_REF, (m, pre, id) => {
    const code = find(Number(id));
    return code ? pre + code : m;
  });
  if (!names.length) return swap(text);
  const re = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?!\\d)`, 'gi');
  return text.split(re).map((s, i) => (i % 2 ? s : swap(s))).join('');
}
