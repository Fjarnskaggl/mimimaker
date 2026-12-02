// Sticker sheets: the pictures on custom pieces' faces (compiled.stickers,
// see src/pieces/custom.js), laid out on A4 or US Letter sticker paper.
//
//   stickers-<paper>.pdf   print at 100 %, cut along the thin lines by hand;
//                          each sticker's number and the part it goes on are
//                          printed under it, with a 50 mm line to check scale.
//   print-then-cut-N.svg   Design Space's print area (6.75 × 9.25 in) with
//                          the stickers alone on a clear background: Design
//                          Space prints them and cuts round each one. The app
//                          also renders these as PNG, which Design Space
//                          takes most reliably.
//
// A picture overruns its cut line by STICKER_BLEED, so a cut a hair off
// still shows picture, not white paper.

import { codeOf } from '../codes.js';
import { PRINT_AREA } from './printcut.js';
import { offsetPolygon } from './laser.js';
import { PdfCanvas, pdfDocument, MM } from './pdf.js';

export const PAPERS = {
  a4: { name: 'A4', size: [210, 297] },
  letter: { name: 'US Letter', size: [215.9, 279.4] },
};
/** Picture past each cut line (mm). */
export const STICKER_BLEED = 1;
const MARGIN = 10; // most printers can't print the last few mm
const GAP = 3; // between stickers, so each one cuts and peels on its own
const LABEL = 4; // the line under a sticker that says where it goes
const MAX_TILES = 400;

const f = (v) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const label = (s) => `${s.id} → ${s.part != null ? `${s.partCode || `#${s.part}`} ` : ''}${s.face}`;

/**
 * Lay the kit's stickers out on paper (mode 'hand') or in Design Space's
 * print area (mode 'cricut'). Returns { sheets: [{ w, h, index, count,
 * placements: [{ sticker, x, y }] }], oversize: [sticker] }. A placement's
 * x, y is the top-left corner of the sticker itself (its bleed is outside).
 */
export function stickerSheets(compiled, { paper = 'a4', mode = 'hand' } = {}) {
  const cricut = mode === 'cricut';
  const [W, H] = cricut ? [PRINT_AREA.w, PRINT_AREA.h] : (PAPERS[paper] || PAPERS.a4).size;
  const margin = cricut ? 2 : MARGIN;
  const bleed = cricut ? 0 : STICKER_BLEED;
  const below = cricut ? 0 : LABEL;
  const room = [W - 2 * margin, H - 2 * margin];
  const oversize = [];
  const items = [];
  for (const s0 of compiled.stickers || []) {
    const s = s0.part != null ? { ...s0, partCode: codeOf(compiled, s0.part) } : s0; // the part's code (K5) under the sticker
    const w = s.w + 2 * bleed, h = s.h + 2 * bleed + below;
    if (w > room[0] + 1e-9 || h > room[1] + 1e-9) oversize.push(s);
    else items.push({ s, w, h });
  }
  items.sort((a, b) => b.h - a.h || b.w - a.w);
  const sheets = [];
  for (const it of items) {
    let placed = false;
    for (const sh of sheets) {
      for (const shelf of sh.shelves) {
        if (it.h <= shelf.h + 1e-9 && shelf.x + it.w <= room[0] + 1e-9) { put(sh, it, shelf.x, shelf.y); shelf.x += it.w + GAP; placed = true; break; }
      }
      if (placed) break;
      if (sh.usedH + it.h <= room[1] + 1e-9) { sh.shelves.push({ y: sh.usedH, h: it.h, x: it.w + GAP }); put(sh, it, 0, sh.usedH); sh.usedH += it.h + GAP; placed = true; break; }
    }
    if (!placed) {
      const sh = { w: W, h: H, mode, paper, placements: [], shelves: [{ y: 0, h: it.h, x: it.w + GAP }], usedH: it.h + GAP };
      put(sh, it, 0, 0);
      sheets.push(sh);
    }
  }
  function put(sh, it, x, y) { sh.placements.push({ sticker: it.s, x: margin + x + bleed, y: margin + y + bleed }); }
  sheets.forEach((sh, i) => { delete sh.shelves; delete sh.usedH; sh.index = i + 1; sh.count = sheets.length; });
  return { sheets, oversize };
}

/**
 * Where a picture of image.w × image.h pixels sits on a sticker, as rects in
 * the sticker's own mm (x right, y down, 0,0 its top-left corner). Fill covers
 * the sticker and crops, fit shows the whole picture, repeat tiles it; zoom
 * enlarges and x, y (0…1) slide it.
 */
export function stickerImageRects(s, image) {
  const zoom = s.zoom || 1, px = s.x ?? 0.5, py = s.y ?? 0.5;
  if (!(image?.w > 0 && image?.h > 0)) return [];
  if (s.crop) {
    // a cutout: the part of the picture inside its outline's frame covers the sticker
    const [c0, c1, c2, c3] = s.crop, kx = s.w / ((c2 - c0) * image.w), ky = s.h / ((c3 - c1) * image.h);
    return [{ x: -c0 * image.w * kx + 0, y: -c1 * image.h * ky + 0, w: image.w * kx, h: image.h * ky }];
  }
  if (s.fit === 'repeat') {
    const k = (Math.min(s.w / image.w, s.h / image.h) * zoom) / 3;
    const tw = image.w * k, th = image.h * k;
    const ox = -px * tw, oy = -py * th;
    const out = [];
    for (let y = oy; y < s.h && out.length < MAX_TILES; y += th) for (let x = ox; x < s.w && out.length < MAX_TILES; x += tw) out.push({ x, y, w: tw, h: th });
    return out;
  }
  const k = (s.fit === 'fit' ? Math.min(s.w / image.w, s.h / image.h) : Math.max(s.w / image.w, s.h / image.h)) * zoom;
  const w = image.w * k, h = image.h * k;
  return [{ x: (s.w - w) * px + 0, y: (s.h - h) * py + 0, w, h }]; // + 0: no -0
}

/** A sticker's outline on the sheet: its y-up polys flipped onto the page at (x, y). */
const onSheet = (pl, polys = pl.sticker.polys) => polys.map((poly) => poly.map(([u, v]) => [pl.x + u, pl.y + pl.sticker.h - v]));
const pathOf = (loops) => loops.map((l) => `M${l.map((q) => `${f(q[0])} ${f(q[1])}`).join('L')}Z`).join('');

/**
 * A sticker's picture at its placement (pl.x, pl.y its top-left corner), as
 * a clip path and the clipped picture: { def, body }. `white` backs it with
 * paper white (for a printer), else it is see-through (print then cut).
 */
export function stickerMarkup(pl, images = {}, { id, bleed = STICKER_BLEED, white = true } = {}) {
  const s = pl.sticker;
  const outline = onSheet(pl);
  const clip = bleed ? outline.map((l) => offsetPolygon(l, bleed)) : outline;
  const img = images[s.image];
  const rects = stickerImageRects({ ...s, w: s.w + 2 * bleed, h: s.h + 2 * bleed }, img).map((r) => ({ ...r, x: r.x + pl.x - bleed, y: r.y + pl.y - bleed }));
  return {
    def: `<clipPath id="${esc(id)}"><path d="${pathOf(clip)}"/></clipPath>`,
    body: `<g clip-path="url(#${esc(id)})">${white ? `<path d="${pathOf(clip)}" fill="#ffffff"/>` : ''}${rects.map((r) => `<image href="${esc(img.src)}" x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" preserveAspectRatio="none"/>`).join('')}</g>`,
    outline: pathOf(outline),
  };
}

/** One sheet as SVG (mm). images: kit.images. mode 'cricut' leaves out cut lines, labels and the ruler. */
export function stickerSheetSVG(sheet, images = {}, { title = '', mode = sheet.mode || 'hand' } = {}) {
  const hand = mode !== 'cricut';
  const bleed = hand ? STICKER_BLEED : 0;
  const defs = [], body = [];
  sheet.placements.forEach((pl, i) => {
    const s = pl.sticker, outline = onSheet(pl);
    const m = stickerMarkup(pl, images, { id: `s${i + 1}`, bleed, white: hand });
    defs.push(m.def);
    body.push(m.body);
    if (hand) {
      body.push(`<path class="cut" d="${pathOf(outline)}" fill="none" stroke="#c8336a" stroke-width="0.2"/>`);
      body.push(`<text x="${f(pl.x)}" y="${f(pl.y + s.h + bleed + 3)}" font-family="Helvetica, Arial, sans-serif" font-size="2.6" fill="#333333">${esc(label(s))}</text>`);
    }
  });
  if (hand) {
    const y = sheet.h - MARGIN + 4;
    body.push(`<line x1="${MARGIN}" y1="${f(y)}" x2="${MARGIN + 50}" y2="${f(y)}" stroke="#333333" stroke-width="0.3"/>`);
    body.push(`<text x="${MARGIN + 52}" y="${f(y + 1)}" font-family="Helvetica, Arial, sans-serif" font-size="2.6" fill="#333333">50 mm: print at 100 %, not "fit to page"</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(sheet.w)}mm" height="${f(sheet.h)}mm" viewBox="0 0 ${f(sheet.w)} ${f(sheet.h)}">`
    + (title ? `<title>${esc(title)}</title>` : '')
    + `<defs>${defs.join('')}</defs>${body.join('')}</svg>`;
}

// ------------------------------------------------------------------- PDF
/** A data URL's bytes as a binary string. */
function dataBytes(src) {
  const b64 = String(src).split(',')[1] || '';
  return typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('latin1');
}
/** A JPEG's size and colour components, from its start-of-frame marker; null if it isn't one. */
export function jpegInfo(bin) {
  if (bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bin.length) {
    if (bin.charCodeAt(i) !== 0xff) { i++; continue; }
    const m = bin.charCodeAt(i + 1);
    if (m === 0xff) { i++; continue; } // fill byte
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue; } // markers with no length
    const len = (bin.charCodeAt(i + 2) << 8) | bin.charCodeAt(i + 3);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: (bin.charCodeAt(i + 5) << 8) | bin.charCodeAt(i + 6), w: (bin.charCodeAt(i + 7) << 8) | bin.charCodeAt(i + 8), comps: bin.charCodeAt(i + 9) };
    }
    i += 2 + len;
  }
  return null;
}

/**
 * The sheets as a PDF at 100 %: each sticker's picture clipped to its outline
 * plus bleed, a thin cut line, its label, and a 50 mm check line. Only JPEG
 * pictures are embedded (the app passes JPEG copies of others); a sticker
 * without one prints as its outline.
 */
/**
 * One page's picture store: xobj(imageId) gives the JPEG's PDF entry (null
 * for a picture that isn't a JPEG); list() the ones used, for page.images.
 */
export function pdfImageStore(images = {}) {
  const used = new Map(); // image id -> { name, ... }
  const xobj = (id) => {
    if (used.has(id)) return used.get(id);
    const img = images[id];
    let entry = null;
    if (img && /^data:image\/jpeg;/.test(img.src)) {
      const data = dataBytes(img.src);
      const info = jpegInfo(data);
      if (info) entry = { name: `Im${used.size + 1}`, data, ...info };
    }
    used.set(id, entry);
    return entry;
  };
  return { xobj, list: () => [...used.values()].filter(Boolean) };
}

/** A sticker's picture on a PDF page, clipped to its outline plus bleed (no cut line). */
export function drawStickerPDF(c, pl, images, store, bleed = STICKER_BLEED) {
  const s = pl.sticker;
  const clip = onSheet(pl).map((l) => (bleed ? offsetPolygon(l, bleed) : l));
  const im = store.xobj(s.image);
  if (!im) return;
  c.save();
  for (const l of clip) c.polyline(l, true);
  c.clip();
  for (const r of stickerImageRects({ ...s, w: s.w + 2 * bleed, h: s.h + 2 * bleed }, images[s.image])) {
    c.ops.push(`q ${f(r.w * MM)} 0 0 ${f(r.h * MM)} ${c.X(r.x + pl.x - bleed)} ${c.Y(r.y + pl.y - bleed + r.h)} cm /${im.name} Do Q`);
  }
  c.restore();
}

/** A sticker's outline on the sheet (y down), for cut lines. */
export const stickerOutline = (pl) => onSheet(pl);

export function stickerPDF(sheets, images = {}, { title = '' } = {}) {
  const pages = sheets.map((sheet) => {
    const c = new PdfCanvas(sheet.w, sheet.h);
    const store = pdfImageStore(images);
    for (const pl of sheet.placements) {
      const s = pl.sticker;
      const outline = onSheet(pl);
      drawStickerPDF(c, pl, images, store);
      c.strokeColor(0.78, 0.2, 0.42).lineWidth(0.2).dash([]);
      for (const l of outline) c.polyline(l, true);
      c.stroke();
      c.fillColor(0.2, 0.2, 0.2).text(pl.x, pl.y + s.h + STICKER_BLEED + 3, 7, label(s));
    }
    const y = sheet.h - MARGIN + 4;
    c.strokeColor(0.2, 0.2, 0.2).lineWidth(0.3).moveTo(MARGIN, y).lineTo(MARGIN + 50, y).stroke();
    c.fillColor(0.2, 0.2, 0.2).text(MARGIN + 52, y + 1, 7, '50 mm: print at 100 %, not "fit to page"');
    const page = c.page();
    page.images = store.list();
    return page;
  });
  return pdfDocument(pages, { title: title ? `${title} - stickers` : 'Stickers' });
}

export function stickerReadme(compiled, { paper = 'a4', oversize = [] } = {}) {
  const P = PAPERS[paper] || PAPERS.a4;
  const list = (compiled.stickers || []).map((s) => `  ${s.id}  ${s.group}, ${s.face}${s.part != null ? ` -> part ${codeOf(compiled, s.part)}` : ''}  (${s.w.toFixed(1)} x ${s.h.toFixed(1)} mm)`);
  return `Stickers for your own pieces.\n\n`
    + `By hand: print stickers-${paper}.pdf on ${P.name} sticker paper at 100 % (turn off "fit to page").\n`
    + 'Check the 50 mm line with a ruler, then cut along each thin line. Glossy or matte both work;\n'
    + 'a laser printer\'s toner is the most rub-proof.\n\n'
    + 'Cricut: in Design Space, upload print-then-cut-N.png (or the .svg), keep its size, Make It,\n'
    + 'print on sticker paper with Add Bleed on, and let the machine cut round each sticker.\n\n'
    + 'Stick each one on while the parts are flat, before gluing: the build steps say where.\n\n'
    + `${list.join('\n')}\n`
    + (oversize.length ? `\n${oversize.map((s) => s.id).join(', ')} ${oversize.length > 1 ? 'are' : 'is'} bigger than the paper, so ${oversize.length > 1 ? 'they are' : 'it is'} left out: print ${oversize.length > 1 ? 'them' : 'it'} on a bigger sheet or make the piece smaller.\n` : '');
}

/** The stickers folder for the kit zip; [] when the kit has no stickers. */
export function kitStickerFiles(compiled, kit, { images = kit.images || {} } = {}) {
  if (!compiled.stickers?.length) return [];
  const paper = Object.hasOwn(PAPERS, kit.stickerPaper) ? kit.stickerPaper : 'a4';
  const hand = stickerSheets(compiled, { paper });
  const cricut = stickerSheets(compiled, { mode: 'cricut' });
  return [
    { name: `stickers/stickers-${paper}.pdf`, data: stickerPDF(hand.sheets, images, { title: kit.name }) },
    ...cricut.sheets.map((s) => ({ name: `stickers/print-then-cut-${s.index}.svg`, data: stickerSheetSVG(s, kit.images || {}, { title: `${kit.name} stickers ${s.index}`, mode: 'cricut' }) })),
    { name: 'stickers/README.txt', data: stickerReadme(compiled, { paper, oversize: hand.oversize }) },
  ];
}
