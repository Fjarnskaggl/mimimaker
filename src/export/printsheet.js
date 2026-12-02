// The print sheet: everything in the kit that is printed rather than cut
// plain, on A4 or US Letter, coded like the cut sheets. It takes the letter
// after the last cut sheet (P when the cut sheets run A to N).
//
//   - wallpaper and floor covering in their pattern (src/textures)
//   - painted card parts printed instead of coloured: the picture in a frame,
//     a TV screen, paper handles in brass (PRINTED_PAINTS)
//   - book spines for each shelf of a bookshelf (compiled.prints, P1, P2…)
//   - the stickers of custom pieces and catalogue faces (S1, S2…)
//
// Cut parts keep their own code (K1, F6, a panel of a big wall G1a); only
// what is never cut on the machine is numbered on the print sheet.
//
//   print-sheet-<paper>.pdf   print at 100 %, cut on the thin lines by hand
//   print-then-cut-N.svg      Design Space's print area, the same things
//                             with no labels: it prints them and cuts round

import { partCode } from '../codes.js';
import { printableParts, splitPart, scoreSegments, textureMarkup, drawTexturePDF, outlinePath, PRINT_AREA } from './printcut.js';
import { placementTransform } from '../nest.js';
import { kerfOffset } from './laser.js';
import { PAPERS, stickerMarkup, drawStickerPDF, pdfImageStore, stickerOutline } from './stickers.js';
import { PdfCanvas, pdfDocument } from './pdf.js';
import { TEXTURES } from '../textures/index.js';

const MARGIN = 10; // most printers can't print the last few mm
const HEADER = 15; // the sheet's letter and title
const FOOTER = 9; // the 50 mm check line
const LABEL = 6.5; // the code bubble and name under each thing
const GAP = 4;
const BLEED = 1; // picture past each cut line
const R = 2.3; // code bubble radius
const INK = '#24190e', MUTED = '#7a6a5a';
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255); };

const f = (v) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const short = (s, n = 26) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const plain = (s) => String(s).replace(/…/g, '...'); // the PDF's Helvetica has no ellipsis

/**
 * Everything printed, as part-like things to lay out:
 * [{ kind: 'part' | 'print' | 'sticker', code, name, group, part: { id, w, h, polys, printSource? }, look?, sticker? }].
 * Parts too big for the paper come in panels (K1a, K1b…).
 */
export function printItems(kit, compiled) {
  // fits: there is room for it on the kit's paper (walls and floors always fit, in panels)
  const [W, H] = (PAPERS[kit.stickerPaper] || PAPERS.a4).size;
  const room = [W - 2 * MARGIN, H - 2 * MARGIN - HEADER - FOOTER];
  const fit = (it) => {
    if (it.kind === 'part' && it.part.print) return true;
    const w = it.part.w + 2 * BLEED, h = it.part.h + 2 * BLEED;
    return (w <= room[0] && h + LABEL <= room[1]) || (it.kind !== 'sticker' && h <= room[0] && w + LABEL <= room[1]);
  };
  const items = [];
  try {
    for (const { part, look } of printableParts(compiled, kit, { painted: true })) items.push({ kind: 'part', code: partCode(part), name: part.name, group: part.group, part, look });
  } catch (e) { console.warn('printed parts skipped:', e); }
  for (const pr of compiled.prints || []) items.push({ kind: 'print', code: pr.code, name: pr.name, group: pr.group, part: { id: pr.code, w: pr.w, h: pr.h, polys: pr.polys }, look: pr.look });
  for (const s of compiled.stickers || []) items.push({ kind: 'sticker', code: s.id, name: `${s.group}, ${s.face}`, group: s.group, part: { id: s.id, w: s.w, h: s.h, polys: s.polys }, sticker: s });
  for (const it of items) it.fits = fit(it);
  return items;
}

/**
 * Lay the kit's prints out on paper (mode 'hand') or in Design Space's print
 * area (mode 'cricut'). Returns { pages: [{ w, h, letter, index, count, mode,
 * placements: [{ item, part, rot, w, h, x, y }] }], oversize: [item] }:
 * x, y is the top-left corner of the thing itself, w × h its size as placed.
 */
export function printSheetLayout(kit, compiled, { paper = 'a4', mode = 'hand' } = {}) {
  const cricut = mode === 'cricut';
  const [W, H] = cricut ? [PRINT_AREA.w, PRINT_AREA.h] : (PAPERS[paper] || PAPERS.a4).size;
  const margin = cricut ? 2 : MARGIN, top = cricut ? 0 : HEADER, bottom = cricut ? 0 : FOOTER;
  const bleed = cricut ? 0 : BLEED, below = cricut ? 0 : LABEL;
  const room = [W - 2 * margin, H - 2 * margin - top - bottom];
  const oversize = [], boxes = [];
  for (const it of printItems(kit, compiled)) {
    // a wall bigger than the paper comes in panels that butt together
    let panels = [it.part];
    if (it.kind === 'part' && it.part.print) { // a picture or a screen stays whole
      try { panels = splitPart(it.part, room[0] - 2 * bleed, room[1] - 2 * bleed - below); } catch { oversize.push(it); continue; }
    }
    for (const part of panels) {
      const code = it.kind === 'part' ? it.code + String(part.id).replace(/^\d+/, '') : it.code;
      const labelW = cricut ? 0 : 2 * R + 1.5 + short(it.name).length * 1.25;
      const size = (rot) => {
        const [w, h] = rot ? [part.h, part.w] : [part.w, part.h];
        return { w: Math.max(w + 2 * bleed, labelW), h: h + 2 * bleed + below, pw: w, ph: h };
      };
      const fits = (s) => s.w <= room[0] + 1e-9 && s.h <= room[1] + 1e-9;
      let rot = false, s = size(false);
      if (!fits(s) && it.kind !== 'sticker' && fits(size(true))) { rot = true; s = size(true); }
      if (!fits(s)) { oversize.push(it); continue; }
      boxes.push({ item: { ...it, code }, part, rot, ...s });
    }
  }
  // the small things (spines, pictures, handles, stickers) together first, then the walls and floors
  const big = (b) => (b.item.kind === 'part' && b.item.part.print ? 1 : 0);
  boxes.sort((a, b) => big(a) - big(b) || b.h - a.h || b.w - a.w || a.item.code.localeCompare(b.item.code, 'en', { numeric: true }));
  // stickers on pages of their own, to go through the printer on sticker paper
  boxes.sort((a, b) => Number(a.item.kind === 'sticker') - Number(b.item.kind === 'sticker'));
  const pages = [];
  const put = (pg, b, x, y) => pg.placements.push({ item: b.item, part: b.part, look: b.item.look, sticker: b.item.sticker, rot: b.rot, w: b.pw, h: b.ph, x: margin + x + bleed, y: margin + top + y + bleed });
  for (const b of boxes) {
    let placed = false;
    const sticky = b.item.kind === 'sticker';
    for (const pg of pages) {
      if (!!pg.stickers !== sticky) continue;
      for (const shelf of pg.shelves) if (b.h <= shelf.h + 1e-9 && shelf.x + b.w <= room[0] + 1e-9) { put(pg, b, shelf.x, shelf.y); shelf.x += b.w + GAP; placed = true; break; }
      if (placed) break;
      if (pg.usedH + b.h <= room[1] + 1e-9) { pg.shelves.push({ y: pg.usedH, h: b.h, x: b.w + GAP }); put(pg, b, 0, pg.usedH); pg.usedH += b.h + GAP; placed = true; break; }
    }
    if (!placed) {
      const pg = { w: W, h: H, mode, paper, letter: compiled.printLetter, ...(sticky ? { stickers: true } : {}), placements: [], shelves: [{ y: 0, h: b.h, x: b.w + GAP }], usedH: b.h + GAP };
      put(pg, b, 0, 0);
      pages.push(pg);
    }
  }
  pages.forEach((pg, i) => { delete pg.shelves; delete pg.usedH; pg.index = i + 1; pg.count = pages.length; });
  return { pages, oversize };
}

// a sticker's placement in the shape stickers.js draws (x, y its top-left corner)
const asSticker = (pl) => ({ sticker: pl.sticker, x: pl.x, y: pl.y });
const codesOf = (page) => {
  const own = page.placements.filter((pl) => pl.item.kind === 'print').map((pl) => pl.item.code);
  return own.length ? `${own[0]}${own.length > 1 ? `-${own.at(-1)}` : ''} · ` : '';
};

const flatColour = (look) => {
  const t = TEXTURES.find((x) => x.id === look?.id);
  const colors = look?.params?.colors || t?.params?.colors || ['#e8d3a6'];
  return colors[look?.id === 'tiles' || look?.id === 'brick' ? colors.length - 1 : 0];
};
// a printed net's lines, on the sheet: its folds dashed, so it creases where it should, and
// the scores that only mark drawers and doors as thin solid lines, not to be folded
const segKey = ([a, b]) => [a, b].map((q) => q.map((v) => Math.round(v * 100)).join(',')).sort().join(' ');
const netLines = (page) => {
  const folds = [], marks = [];
  for (const pl of page.placements) {
    if (pl.sticker || !pl.part.printLook) continue;
    const T = placementTransform(pl);
    const fold = scoreSegments(pl.part.folds || []);
    const foldKeys = new Set(fold.map(segKey));
    folds.push(...fold.map(([a, b]) => [T(a), T(b)]));
    for (const sg of scoreSegments(pl.part.scores)) if (!foldKeys.has(segKey(sg))) marks.push([T(sg[0]), T(sg[1])]);
  }
  return { folds, marks };
};
const segPath = (segs) => segs.map(([a, b]) => `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`).join('');
const howTo = (page) => (page.stickers ? 'print at 100 % on sticker paper, then cut on the thin lines' : 'print at 100 %, then cut on the thin lines');

/** One page as SVG (mm). images: kit.images. Cricut pages have no paper, labels or check line. */
export function printPageSVG(page, images = {}, { title = '', scale = 12, idPrefix = 'ps', lite = false } = {}) {
  const hand = page.mode !== 'cricut';
  const bleed = hand ? BLEED : 0;
  const net = hand ? netLines(page) : { folds: [], marks: [] };
  const defs = [], body = [], cuts = [], labels = [];
  page.placements.forEach((pl, i) => {
    const id = `${idPrefix}${page.index}-${i + 1}`;
    if (pl.sticker) {
      const m = stickerMarkup(asSticker(pl), images, { id, bleed, white: hand });
      defs.push(m.def); body.push(m.body); cuts.push(m.outline);
    } else {
      const T = placementTransform(pl);
      const clip = (bleed ? kerfOffset(pl.part.polys, 2 * bleed) : pl.part.polys).map((l) => `M${l.map(T).map((q) => `${f(q[0])} ${f(q[1])}`).join('L')}Z`).join('');
      defs.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${clip}"/></clipPath>`);
      // lite (the Make card's preview): a wall, floor or patterned net shows its pattern's ground colour, not every plank and sprig
      const art = lite && (pl.part.print || pl.part.printLook) ? `<path d="${clip}" fill="${esc(flatColour(pl.look))}"/>` : textureMarkup(pl, { scale, bleed });
      body.push(`<g id="print-${esc(pl.item.code)}" clip-path="url(#${id})"><title>${esc(pl.item.code)} ${esc(pl.item.name)}</title>${art}</g>`);
      cuts.push(outlinePath(pl));
    }
    if (hand) {
      const bx = pl.x - bleed + R, by = pl.y + pl.h + bleed + 1 + R;
      labels.push(`<g class="print-code" data-code="${esc(pl.item.code)}"><circle cx="${f(bx)}" cy="${f(by)}" r="${R}" fill="#ffffff" stroke="${INK}" stroke-width="0.3"/>`
        + `<text x="${f(bx)}" y="${f(by)}" font-size="${pl.item.code.length > 3 ? 1.6 : 1.9}" font-family="IBM Plex Mono, ui-monospace, Menlo, monospace" font-weight="600" fill="${INK}" text-anchor="middle" dominant-baseline="central">${esc(pl.item.code)}</text>`
        + `<text x="${f(bx + R + 1.2)}" y="${f(by)}" font-size="2.3" font-family="Helvetica, Arial, sans-serif" fill="${MUTED}" dominant-baseline="central">${esc(short(pl.item.name))}</text></g>`);
    }
  });
  const head = hand ? `<g class="print-head"><rect x="${MARGIN}" y="${MARGIN}" width="9" height="9" rx="1.2" fill="${INK}"/>`
    + `<text x="${MARGIN + 4.5}" y="${MARGIN + 4.6}" font-size="6.2" font-family="Helvetica, Arial, sans-serif" font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="central">${esc(page.letter || '')}</text>`
    + `<text x="${MARGIN + 12}" y="${MARGIN + 4}" font-size="4" font-family="Helvetica, Arial, sans-serif" font-weight="700" fill="${INK}">${esc(title ? `${title} · print sheet ${page.letter}` : `Print sheet ${page.letter}`)}</text>`
    + `<text x="${MARGIN + 12}" y="${MARGIN + 8.4}" font-size="2.6" font-family="Helvetica, Arial, sans-serif" fill="${MUTED}">${esc(`${codesOf(page)}page ${page.index} of ${page.count} · ${howTo(page)}`)}</text></g>` : '';
  const foot = hand ? `<g class="print-scale"><line x1="${MARGIN}" y1="${f(page.h - MARGIN - 3)}" x2="${MARGIN + 50}" y2="${f(page.h - MARGIN - 3)}" stroke="${INK}" stroke-width="0.4"/>`
    + `<line x1="${MARGIN}" y1="${f(page.h - MARGIN - 5)}" x2="${MARGIN}" y2="${f(page.h - MARGIN - 1)}" stroke="${INK}" stroke-width="0.4"/><line x1="${MARGIN + 50}" y1="${f(page.h - MARGIN - 5)}" x2="${MARGIN + 50}" y2="${f(page.h - MARGIN - 1)}" stroke="${INK}" stroke-width="0.4"/>`
    + `<text x="${MARGIN + 53}" y="${f(page.h - MARGIN - 3)}" font-size="2.4" font-family="Helvetica, Arial, sans-serif" fill="${MUTED}" dominant-baseline="central">50 mm: measure it to check the print is actual size</text></g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="print-sheet" width="${f(page.w)}mm" height="${f(page.h)}mm" viewBox="0 0 ${f(page.w)} ${f(page.h)}">`
    + (title ? `<title>${esc(title)} print sheet ${esc(page.letter || '')} ${page.index}</title>` : '')
    + (hand ? `<rect width="${f(page.w)}" height="${f(page.h)}" fill="#ffffff"/>` : '')
    + `<defs>${defs.join('')}</defs>${head}${body.join('')}`
    + (hand ? `<path class="cut" d="${cuts.join('')}" fill="none" stroke="${INK}" stroke-width="0.2"/>` : '')
    + (hand && net.folds.length ? `<path class="fold" d="${segPath(net.folds)}" fill="none" stroke="${INK}" stroke-width="0.2" stroke-dasharray="1.2 0.9"/>` : '')
    + (hand && net.marks.length ? `<path class="mark" d="${segPath(net.marks)}" fill="none" stroke="${INK}" stroke-width="0.12"/>` : '')
    + `${labels.join('')}${foot}</svg>`;
}

/** One printed thing on its own, no labels (the guide's small previews). */
export function printItemSVG(item, images = {}, { scale = 12 } = {}) {
  const pl = { item, part: item.part, look: item.look, sticker: item.sticker, rot: false, w: item.part.w, h: item.part.h, x: 0, y: 0 };
  return printPageSVG({ w: item.part.w, h: item.part.h, mode: 'cricut', index: 1, count: 1, placements: [pl] }, images, { scale, idPrefix: `pi-${String(item.code).replace(/[^A-Za-z0-9]/g, '')}-` })
    .replace('class="print-sheet"', 'class="print-item" role="img" aria-label="' + esc(`${item.code} ${item.name}`) + '"');
}

const ring = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]);

/** The pages as a PDF at 100 %. Stickers' pictures must be JPEGs (the app passes JPEG copies). */
export function printSheetPDF(pages, images = {}, { title = '', scale = 12 } = {}) {
  const docPages = pages.map((page) => {
    const c = new PdfCanvas(page.w, page.h);
    const store = pdfImageStore(images);
    for (const pl of page.placements) {
      if (pl.sticker) drawStickerPDF(c, asSticker(pl), images, store, BLEED);
      else drawTexturePDF(c, pl, { scale, bleed: BLEED });
    }
    c.strokeColor(...rgb(INK)).lineWidth(0.2).lineCap(0).dash([]);
    for (const pl of page.placements) {
      if (pl.sticker) for (const l of stickerOutline(asSticker(pl))) c.polyline(l, true);
      else { const T = placementTransform(pl); for (const l of pl.part.polys) c.polyline(l.map(T), true); }
    }
    c.stroke();
    const net = netLines(page);
    if (net.folds.length) {
      c.dash([1.2, 0.9]);
      for (const [a, b] of net.folds) c.moveTo(...a).lineTo(...b);
      c.stroke().dash([]);
    }
    if (net.marks.length) {
      c.lineWidth(0.12);
      for (const [a, b] of net.marks) c.moveTo(...a).lineTo(...b);
      c.stroke().lineWidth(0.2);
    }
    for (const pl of page.placements) {
      const bx = pl.x - BLEED + R, by = pl.y + pl.h + BLEED + 1 + R;
      c.save().fillColor(1, 1, 1).strokeColor(...rgb(INK)).lineWidth(0.3);
      c.polyline(ring(bx, by, R), true);
      c.ops.push('B');
      c.restore();
      const size = pl.item.code.length > 3 ? 4.6 : 5.4;
      c.fillColor(...rgb(INK)).text(bx, by + size * 0.12, size, pl.item.code, { align: 'center' });
      c.fillColor(...rgb(MUTED)).text(bx + R + 1.2, by + 0.8, 6.5, plain(short(pl.item.name)));
    }
    // the sheet's letter and title
    c.fillColor(...rgb(INK)).rect(MARGIN, MARGIN, 9, 9).fill();
    c.fillColor(1, 1, 1).text(MARGIN + 4.5, MARGIN + 6.6, 17, page.letter || '', { align: 'center' });
    c.fillColor(...rgb(INK)).text(MARGIN + 12, MARGIN + 4, 11, plain(title ? `${title} · print sheet ${page.letter}` : `Print sheet ${page.letter}`));
    c.fillColor(...rgb(MUTED)).text(MARGIN + 12, MARGIN + 8.4, 7.4, `${codesOf(page)}page ${page.index} of ${page.count} · ${howTo(page)}`);
    // the check line
    const y = page.h - MARGIN - 3;
    c.strokeColor(...rgb(INK)).lineWidth(0.4).moveTo(MARGIN, y).lineTo(MARGIN + 50, y).stroke();
    c.moveTo(MARGIN, y - 2).lineTo(MARGIN, y + 2).stroke().moveTo(MARGIN + 50, y - 2).lineTo(MARGIN + 50, y + 2).stroke();
    c.fillColor(...rgb(MUTED)).text(MARGIN + 53, y + 0.9, 6.8, '50 mm: measure it to check the print is actual size');
    const out = c.page();
    out.images = store.list();
    return out;
  });
  return pdfDocument(docPages, { title: title ? `${title} - print sheet` : 'Print sheet' });
}

/** README for the prints folder. */
export function printSheetReadme(kit, compiled, { paper = 'a4', oversize = [], pages = [] } = {}) {
  const P = PAPERS[paper] || PAPERS.a4;
  const items = printItems(kit, compiled);
  const list = items.map((it) => `  ${it.code.padEnd(5)} ${it.name}${it.group && !it.name.startsWith(it.group) ? ` (${it.group})` : ''}  ${it.part.w.toFixed(1)} x ${it.part.h.toFixed(1)} mm`);
  return `Print sheet ${compiled.printLetter}: everything in the kit that is printed rather than cut plain.\n\n`
    + `print-sheet-${paper}.pdf: print on ${P.name} at 100 % (turn off "fit to page") and measure the\n`
    + '50 mm line to check. Plain matte paper or card is fine.\n'
    + (items.some((it) => it.kind === 'sticker') ? 'The S stickers come on pages of their own: print those on sticker paper. (The stickers folder has\nthem too, on their own; print them from one place, not both.)\n' : '')
    + 'Cut on the thin lines: the pictures run 1 mm past them, so a cut a hair off still shows picture.\n\n'
    + 'Cricut: in Design Space upload print-then-cut-N.svg, keep its size, Make It and print with\n'
    + 'Add Bleed on, then let the machine cut round each one.\n\n'
    + 'Codes: parts that are also on the cut sheets keep their code (cut the plain or the printed one,\n'
    + `not both); a wall bigger than the paper comes in panels (a, b, ...). ${compiled.printLetter}1, ${compiled.printLetter}2, ... are only printed.\n`
    + 'The build steps say where each one goes.\n\n'
    + `${list.join('\n')}\n`
    + (pages.length ? `\n${pages.length} page${pages.length === 1 ? '' : 's'} on ${P.name}.\n` : '')
    + (oversize.length ? `\n${[...new Set(oversize.map((it) => it.code))].join(', ')} won't fit on ${P.name}, so ${oversize.length > 1 ? 'they are' : 'it is'} left out: print on bigger paper or cut it plain.\n` : '');
}

/** The prints folder for the kit zip; [] when nothing is printed. images: JPEG copies for the PDF. */
export function kitPrintSheetFiles(kit, compiled, { images = kit.images || {}, svgImages = kit.images || {} } = {}) {
  const paper = Object.hasOwn(PAPERS, kit.stickerPaper) ? kit.stickerPaper : 'a4';
  const hand = printSheetLayout(kit, compiled, { paper });
  if (!hand.pages.length) return [];
  const cricut = printSheetLayout(kit, compiled, { mode: 'cricut' });
  const scale = kit.scale;
  return [
    { name: `prints/print-sheet-${paper}.pdf`, data: printSheetPDF(hand.pages, images, { title: kit.name, scale }) },
    ...cricut.pages.map((pg) => ({ name: `prints/print-then-cut-${pg.index}.svg`, data: printPageSVG(pg, svgImages, { title: kit.name, scale }) })),
    { name: 'prints/README.txt', data: printSheetReadme(kit, compiled, { paper, oversize: hand.oversize, pages: hand.pages }) },
  ];
}
