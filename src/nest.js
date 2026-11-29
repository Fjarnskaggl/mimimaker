// Packing parts onto material sheets: shelf packing (instant, by bounding
// box) and true-shape nesting (src/export/trueshape.js).

import { nestTrueShape } from './export/trueshape.js';

export const SHEET_MARGIN = 6;
export const PART_GAP = 3;

/**
 * Pack parts (each with w, h in mm) onto as few sheetW × sheetH sheets as
 * possible using first-fit decreasing-height shelves. Parts may rotate 90°.
 * Sheet coordinates are y-down; placements give each part's top-left corner.
 */
export function packParts(parts, sheetW, sheetH, { margin = SHEET_MARGIN, gap = PART_GAP } = {}) {
  const W = sheetW - 2 * margin, H = sheetH - 2 * margin;
  const items = [], oversize = [];
  for (const part of parts) {
    const fitsN = part.w <= W && part.h <= H;
    const fitsR = part.h <= W && part.w <= H;
    if (!fitsN && !fitsR) { oversize.push(part); continue; }
    const rot = fitsR && (!fitsN || part.h > part.w);
    items.push({ part, rot, w: rot ? part.h : part.w, h: rot ? part.w : part.h });
  }
  items.sort((a, b) => b.h - a.h || b.w - a.w);

  const sheets = [];
  const place = (sh, it) => {
    for (const shelf of sh.shelves) {
      if (it.h <= shelf.h && shelf.x + it.w <= W) {
        sh.placements.push({ part: it.part, rot: it.rot, w: it.w, h: it.h, x: margin + shelf.x, y: margin + shelf.y });
        shelf.x += it.w + gap;
        return true;
      }
    }
    if (sh.usedH + it.h <= H) {
      const shelf = { y: sh.usedH, h: it.h, x: it.w + gap };
      sh.shelves.push(shelf);
      sh.usedH += it.h + gap;
      sh.placements.push({ part: it.part, rot: it.rot, w: it.w, h: it.h, x: margin, y: margin + shelf.y });
      return true;
    }
    return false;
  };
  for (const it of items) {
    if (!sheets.some((sh) => place(sh, it))) {
      const sh = { shelves: [], usedH: 0, placements: [] };
      sheets.push(sh);
      place(sh, it);
    }
  }
  return { sheets: sheets.map((s) => ({ w: sheetW, h: sheetH, placements: s.placements })), oversize };
}

/**
 * Shelf packing with the rows across the sheet or down it, whichever needs
 * fewer sheets (a tie keeps rows across, as packParts). Rows down are packed
 * on the sheet turned and turned back: each part's box swaps x and y and turns
 * 90° within it, so the margin and gaps stay the same.
 */
export function packShelves(parts, sheetW, sheetH, opts = {}) {
  const across = packParts(parts, sheetW, sheetH, opts);
  if (sheetW === sheetH || across.sheets.length < 2) return across;
  const down = packParts(parts, sheetH, sheetW, opts);
  if (down.sheets.length >= across.sheets.length) return across;
  return {
    oversize: down.oversize,
    sheets: down.sheets.map((s) => ({
      w: sheetW, h: sheetH,
      placements: s.placements.map((p) => ({ part: p.part, rot: !p.rot, w: p.h, h: p.w, x: p.y, y: p.x })),
    })),
  };
}

// ------------------------------------------------------------- MaxRects
// Free-rectangle packing (after Jylänki's survey): each sheet keeps the list of
// largest empty rectangles, a part goes in the one that scores best, and the
// rectangles it overlaps are split around it. The gap is handled by growing
// every part and the usable area by `gap`, so parts end up `gap` apart and
// inside the margin. Unlike shelf rows it can use the space beside a tall part.

const EPS = 1e-9;
const contains = (a, b) => a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS;

/** The free rectangles left once `r` is taken out of each, with any inside another dropped. */
function splitFree(free, r) {
  const out = [];
  for (const f of free) {
    if (r.x >= f.x + f.w - EPS || r.x + r.w <= f.x + EPS || r.y >= f.y + f.h - EPS || r.y + r.h <= f.y + EPS) { out.push(f); continue; }
    if (r.x > f.x + EPS) out.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
    if (r.x + r.w < f.x + f.w - EPS) out.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h });
    if (r.y > f.y + EPS) out.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
    if (r.y + r.h < f.y + f.h - EPS) out.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h });
  }
  return out.filter((a, i) => !out.some((b, j) => j !== i && contains(a, b) && (!contains(b, a) || j < i)));
}

// how well a w × h part fits free rectangle f: lower is better, compared in order
const SCORES = {
  shortSide: (f, w, h) => [Math.min(f.w - w, f.h - h), Math.max(f.w - w, f.h - h)],
  area: (f, w, h) => [f.w * f.h - w * h, Math.min(f.w - w, f.h - h)],
  bottomLeft: (f, w, h) => [f.y + h, f.x],
};
const better = (s, t) => s[0] < t[0] - EPS || (Math.abs(s[0] - t[0]) <= EPS && s[1] < t[1] - EPS);
// the order parts go in; ties fall back to the order given, so a layout never depends on sort stability
const ORDERS = {
  area: (a, b) => b.W * b.H - a.W * a.H,
  longSide: (a, b) => Math.max(b.W, b.H) - Math.max(a.W, a.H) || b.W * b.H - a.W * a.H,
  perimeter: (a, b) => b.W + b.H - a.W - a.H,
  shortSide: (a, b) => Math.min(b.W, b.H) - Math.min(a.W, a.H) || Math.max(b.W, b.H) - Math.max(a.W, a.H),
};

function bestSpot(sheet, W, H, score) {
  let best = null;
  for (const f of sheet.free) for (const rot of [false, true]) {
    const w = rot ? H : W, h = rot ? W : H;
    if (w > f.w + EPS || h > f.h + EPS) continue;
    const s = SCORES[score](f, w, h);
    if (!best || better(s, best.s)) best = { s, x: f.x, y: f.y, w, h, rot };
  }
  return best;
}

function maxRectsRun(items, sheetW, sheetH, margin, gap, { order, score, firstFit }) {
  const UW = sheetW - 2 * margin + gap, UH = sheetH - 2 * margin + gap;
  const sorted = [...items].sort((a, b) => ORDERS[order](a, b) || a.i - b.i);
  const sheets = [];
  for (const it of sorted) {
    let pick = null, sheet = null;
    for (const sh of sheets) {
      const spot = bestSpot(sh, it.W, it.H, score);
      if (!spot) continue;
      if (firstFit) { pick = spot; sheet = sh; break; }
      if (!pick || better(spot.s, pick.s)) { pick = spot; sheet = sh; }
    }
    if (!pick) {
      sheet = { free: [{ x: 0, y: 0, w: UW, h: UH }], placements: [] };
      sheets.push(sheet);
      pick = bestSpot(sheet, it.W, it.H, score);
    }
    sheet.free = splitFree(sheet.free, pick);
    // the part's own size, not (w + gap) − gap, which can round off
    const { w, h } = it.part;
    sheet.placements.push({ part: it.part, rot: pick.rot, angle: pick.rot ? 90 : 0, x: margin + pick.x, y: margin + pick.y, w: pick.rot ? h : w, h: pick.rot ? w : h });
  }
  return sheets;
}

const placedArea = (sheet) => sheet.placements.reduce((a, p) => a + p.w * p.h, 0);

/**
 * Pack parts with MaxRects, trying every sort order and score with first-fit
 * and best-fit across sheets, and keep the run with the fewest sheets, then
 * the emptiest last sheet (the most useful offcut). The tries run in a fixed
 * order and the first of equals wins, so the same parts give the same layout.
 */
export function packMaxRects(parts, sheetW, sheetH, { margin = SHEET_MARGIN, gap = PART_GAP } = {}) {
  const W = sheetW - 2 * margin, H = sheetH - 2 * margin;
  const items = [], oversize = [];
  parts.forEach((part, i) => {
    if ((part.w <= W && part.h <= H) || (part.h <= W && part.w <= H)) items.push({ part, i, W: part.w + gap, H: part.h + gap });
    else oversize.push(part);
  });
  if (!items.length) return { sheets: [], oversize };
  let best = null;
  for (const order of Object.keys(ORDERS)) for (const score of Object.keys(SCORES)) for (const firstFit of [true, false]) {
    const sheets = maxRectsRun(items, sheetW, sheetH, margin, gap, { order, score, firstFit });
    if (!best || sheets.length < best.length || (sheets.length === best.length && placedArea(sheets.at(-1)) < placedArea(best.at(-1)) - EPS)) best = sheets;
  }
  return { sheets: (best || []).map((s) => ({ w: sheetW, h: sheetH, placements: s.placements })), oversize };
}

/**
 * The layout compileKit uses: shelf rows (either way round), unless MaxRects
 * needs fewer sheets. On a tie the shelf layout stays, so a layout only
 * changes when it saves a sheet. One sheet can't be beaten, so MaxRects only
 * runs when the shelf rows need two or more.
 */
export function packBest(parts, sheetW, sheetH, opts = {}) {
  packWork.runs++;
  const shelf = packShelves(parts, sheetW, sheetH, opts);
  if (shelf.sheets.length < 2) return shelf;
  const rects = packMaxRects(parts, sheetW, sheetH, opts);
  return rects.sheets.length < shelf.sheets.length ? rects : shelf;
}

/** How many times packBest has packed, so tests can count the nesting an edit does. */
export const packWork = { runs: 0 };

// Layouts packBest gave lately, by sheet, spacing and the parts' sizes in order.
// A layout depends on nothing else, so an edit that leaves a material's parts
// the same sizes (moving a piece, a light, a colour) reuses its layout.
const recent = new Map();
const RECENT = 32;

/**
 * packBest, remembering its last few answers. Each answer is handed back with
 * these `parts` in it, in fresh objects, so callers may change what they get.
 */
export function packBestCached(parts, sheetW, sheetH, { margin = SHEET_MARGIN, gap = PART_GAP } = {}) {
  let key = `${sheetW},${sheetH},${margin},${gap}`;
  for (const p of parts) key += `;${p.w},${p.h}`;
  let hit = recent.get(key);
  if (hit) recent.delete(key); // most recent last
  else {
    const res = packBest(parts, sheetW, sheetH, { margin, gap });
    const at = new Map(parts.map((p, i) => [p, i]));
    hit = {
      sheets: res.sheets.map((s) => ({ ...s, placements: s.placements.map((pl) => ({ ...pl, part: at.get(pl.part) })) })),
      oversize: res.oversize.map((p) => at.get(p)),
    };
    if (recent.size >= RECENT) recent.delete(recent.keys().next().value);
  }
  recent.set(key, hit);
  return {
    sheets: hit.sheets.map((s) => ({ ...s, placements: s.placements.map((pl) => ({ ...pl, part: parts[pl.part] })) })),
    oversize: hit.oversize.map((i) => parts[i]),
  };
}

/**
 * Map a point in part coordinates (y-up) to sheet coordinates (y-down).
 * Placements turn by `angle` (0/90/180/270); older ones only carry `rot`
 * (true = 90°).
 */
export function placementTransform(pl) {
  const { w: pw, h: ph } = pl.part;
  const angle = pl.angle ?? (pl.rot ? 90 : 0);
  const turn = angle === 90 ? ([px, py]) => [py, pw - px]
    : angle === 180 ? ([px, py]) => [pw - px, ph - py]
      : angle === 270 ? ([px, py]) => [ph - py, px]
        : ([px, py]) => [px, py];
  return (p) => {
    const [x, y] = turn(p);
    return [pl.x + x, pl.y + (pl.h - y)];
  };
}

/**
 * Best of shelf packing and true-shape nesting: the true-shape layout when it
 * needs no more sheets, otherwise the shelf layout. `method` says which.
 */
export function nestParts(parts, sheetW, sheetH, { margin = SHEET_MARGIN, gap = PART_GAP, ...opts } = {}) {
  const shelf = packBest(parts, sheetW, sheetH, { margin, gap });
  const shaped = nestTrueShape(parts, sheetW, sheetH, { margin, gap, ...opts });
  return shaped.sheets.length <= shelf.sheets.length && shaped.oversize.length <= shelf.oversize.length
    ? { ...shaped, method: 'true-shape' }
    : { ...shelf, method: 'shelf' };
}
