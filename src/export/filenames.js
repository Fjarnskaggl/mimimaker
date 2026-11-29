// File-name slugs for a kit's sheets, unique per material.
//
// A sheet's files are named after its material ("sheet-chipboard-2-0-mm-1.svg").
// The slug keeps only a–z and 0–9, so names in other scripts ("Обои") slug to
// nothing and names that differ only in punctuation ("Board 1.5", "Board 1,5")
// slug the same. Given the kit's sheets, each material gets its own slug: the
// first material with a slug keeps it, later ones add their material id (then
// a counter), and a material whose name slugs to nothing uses its id.

export const slugify = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const keyOf = (m) => m?.id ?? m?.name;

/** Material key → unique slug, for every material on `sheets` plus `extra`. */
export function materialSlugs(sheets = [], extra = null) {
  const mats = new Map();
  // (sheets may be anything: sheets.map(sheetFileName) passes the index here)
  const list = Array.isArray(sheets) ? sheets : [];
  for (const m of [...list.map((s) => s?.material), extra]) if (m && !mats.has(keyOf(m))) mats.set(keyOf(m), m);
  const out = new Map(), taken = new Set();
  const claim = (key, want) => {
    let s = want;
    for (let n = 2; taken.has(s); n++) s = `${want}-${n}`;
    taken.add(s);
    out.set(key, s);
  };
  // named materials first, so a fallback never takes a real name's slug
  const later = [];
  for (const [key, m] of mats) {
    const base = slugify(m.name);
    if (base && !taken.has(base)) claim(key, base);
    else later.push([key, m, base]);
  }
  for (const [key, m, base] of later) {
    const id = slugify(m.id);
    claim(key, base ? (id ? `${base}-${id}` : base) : id || 'sheet');
  }
  return out;
}

/** The slug for `sheet`'s material among the kit's `sheets`. */
export function sheetSlug(sheet, sheets = []) {
  return materialSlugs(sheets, sheet.material).get(keyOf(sheet.material));
}
