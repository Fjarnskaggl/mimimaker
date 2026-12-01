// Sticker sheets on the Make step: the card that previews the kit's stickers
// and downloads them, and the browser-only work behind it (JPEG copies for
// the PDF, PNG sheets for Cricut Print Then Cut). Layout and files are in
// src/export/stickers.js.

import { h } from './dom.js';
import { PAPERS, stickerSheets, stickerSheetSVG, stickerPDF, stickerImageRects, kitStickerFiles } from '../export/stickers.js';

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('picture would not load'));
  img.src = src;
});
const canvasBytes = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(async (b) => resolve(b ? new Uint8Array(await b.arrayBuffer()) : null), type, quality));

/** kit.images with every picture that isn't a JPEG given as a JPEG copy (on white), for the PDF. */
export async function jpegImages(images = {}) {
  const out = {};
  for (const [id, im] of Object.entries(images)) {
    if (/^data:image\/jpeg;/.test(im.src)) { out[id] = im; continue; }
    try {
      const img = await loadImage(im.src);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0);
      out[id] = { ...im, src: c.toDataURL('image/jpeg', 0.92) };
    } catch { /* left out: its sticker prints as an outline */ }
  }
  return out;
}

/** A print-then-cut sheet as a PNG at 300 dpi on a clear background: Design Space cuts round each sticker. */
export async function printCutPNG(sheet, images = {}, dpi = 300) {
  const k = dpi / 25.4;
  const c = document.createElement('canvas');
  c.width = Math.round(sheet.w * k); c.height = Math.round(sheet.h * k);
  const g = c.getContext('2d');
  g.scale(k, k);
  const loaded = new Map();
  for (const pl of sheet.placements) {
    const s = pl.sticker, im = images[s.image];
    if (!im) continue;
    if (!loaded.has(s.image)) loaded.set(s.image, await loadImage(im.src).catch(() => null));
    const img = loaded.get(s.image);
    if (!img) continue;
    g.save();
    g.beginPath();
    for (const poly of s.polys) poly.forEach(([u, v], i) => (i ? g.lineTo(pl.x + u, pl.y + s.h - v) : g.moveTo(pl.x + u, pl.y + s.h - v)));
    g.closePath();
    g.clip('evenodd');
    g.fillStyle = '#ffffff'; g.fillRect(pl.x, pl.y, s.w, s.h);
    for (const r of stickerImageRects(s, im)) g.drawImage(img, pl.x + r.x, pl.y + r.y, r.w, r.h);
    g.restore();
  }
  return canvasBytes(c, 'image/png');
}

/** Every sticker file for the kit zip, PNGs included. */
export async function stickerZipFiles(compiled, kit) {
  if (!compiled.stickers?.length) return [];
  const files = kitStickerFiles(compiled, kit, { images: await jpegImages(kit.images) });
  for (const s of stickerSheets(compiled, { mode: 'cricut' }).sheets) {
    const png = await printCutPNG(s, kit.images).catch(() => null);
    if (png) files.push({ name: `stickers/print-then-cut-${s.index}.png`, data: png });
  }
  return files;
}

/**
 * The Make step's sticker card: a preview of the first sheet, A4 or Letter,
 * and the two downloads. Null when the kit has no stickers.
 * ctx: { kit, compiled, changed, download }
 */
export function stickerCard({ kit, compiled, changed, download, icon }) {
  if (!compiled.stickers?.length) return null;
  const paper = Object.hasOwn(PAPERS, kit.stickerPaper) ? kit.stickerPaper : 'a4';
  const { sheets, oversize } = stickerSheets(compiled, { paper });
  const name = (kit.name || 'kit').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kit';
  const n = compiled.stickers.length;
  const pick = (p) => h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(p === paper),
    onclick: () => { if (p !== paper) { kit.stickerPaper = p; changed(); } },
  }, PAPERS[p].name);
  return h('article', { class: 'sheet-card sticker-card', 'data-stickers': n },
    h('header', {},
      h('span', { class: 'sw sw-sticker' }),
      h('strong', {}, `Stickers · ${PAPERS[paper].name} sticker paper`),
      h('button', { type: 'button', class: 'mm-btn mm-btn--sm', 'data-download': 'stickers-pdf', onclick: async () => download(`${name}-stickers-${paper}.pdf`, stickerPDF(sheets, await jpegImages(kit.images), { title: kit.name }), 'application/pdf') }, icon?.('download'), 'PDF'),
      h('button', { type: 'button', class: 'mm-btn mm-btn--sm', 'data-download': 'stickers-printcut', onclick: async () => {
        const cut = stickerSheets(compiled, { mode: 'cricut' }).sheets;
        for (const s of cut) { const png = await printCutPNG(s, kit.images); if (png) download(`${name}-stickers-print-then-cut-${s.index}.png`, png, 'image/png'); }
      } }, icon?.('download'), 'Print then cut')),
    sheets[0] ? h('div', { class: 'sticker-preview', html: stickerSheetSVG(sheets[0], kit.images, { title: 'Sticker sheet' }) }) : null,
    h('div', { class: 'sticker-paper', role: 'group', 'aria-label': 'Sticker paper' }, Object.keys(PAPERS).map(pick)),
    h('div', { class: 'meta' }, `${n} sticker${n === 1 ? '' : 's'} on ${sheets.length} sheet${sheets.length === 1 ? '' : 's'}. Print at 100 %, not "fit to page".`),
    oversize.length ? h('div', { class: 'meta warn' }, `${oversize.map((s) => s.id).join(', ')} won't fit on ${PAPERS[paper].name}: make the piece smaller or print it on bigger paper.`) : null);
}

