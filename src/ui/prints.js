// The print sheet on the Make step: a card that previews everything the kit
// prints (wallpaper, floors, pictures, handles, book spines, stickers) on one
// coded sheet next to the cut sheets, with A4 or Letter and the downloads.
// Layout and files are in src/export/printsheet.js.

import { h } from './dom.js';
import { makeZip } from '../zip.js';
import { PAPERS } from '../export/stickers.js';
import { printSheetLayout, printPageSVG, printSheetPDF, printItems } from '../export/printsheet.js';
import { jpegImages } from './stickers.js';

const slug = (s) => (s || 'kit').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kit';

/**
 * The print sheet card, or null when nothing in the kit is printed.
 * ctx: { kit, compiled, changed, download, icon }
 */
export function printCard({ kit, compiled, changed, download, icon }) {
  let items = [];
  try { items = printItems(kit, compiled); } catch (e) { console.warn('print sheet skipped:', e); }
  if (!items.length) return null;
  const paper = Object.hasOwn(PAPERS, kit.stickerPaper) ? kit.stickerPaper : 'a4';
  const { pages, oversize } = printSheetLayout(kit, compiled, { paper });
  const letter = compiled.printLetter;
  const name = slug(kit.name);
  const pick = (p) => h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(p === paper),
    onclick: () => { if (p !== paper) { kit.stickerPaper = p; changed(); } },
  }, PAPERS[p].name);
  const own = items.filter((it) => it.kind === 'print').map((it) => it.code);
  const codes = [...new Set(items.map((it) => it.code))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return h('article', { class: 'print-card', 'data-prints': items.length },
    h('header', {},
      h('b', { class: 'sheet-letter-tag', title: `Print sheet ${letter}${own.length ? `: ${own[0]}, ${own[1] || ''}… are only printed` : ''}` }, letter),
      h('span', { class: 'sw sw-print' }),
      h('strong', { title: `Print sheet ${letter} on ${PAPERS[paper].name}` }, 'Print sheet'),
      h('button', { type: 'button', class: 'mm-btn mm-btn--sm', 'data-download': 'prints-pdf', onclick: async () => download(`${name}-print-sheet-${paper}.pdf`, printSheetPDF(pages, await jpegImages(kit.images), { title: kit.name, scale: kit.scale }), 'application/pdf') }, icon?.('download'), 'PDF'),
      h('button', { type: 'button', class: 'mm-btn mm-btn--sm', 'data-download': 'prints-printcut', onclick: () => {
        const cut = printSheetLayout(kit, compiled, { mode: 'cricut' }).pages;
        const files = cut.map((pg) => ({ name: `print-then-cut-${pg.index}.svg`, data: printPageSVG(pg, kit.images || {}, { title: kit.name, scale: kit.scale }) }));
        if (files.length) download(`${name}-print-then-cut.zip`, makeZip(files), 'application/zip');
      } }, icon?.('download'), 'Print then cut')),
    pages[0] ? h('div', { class: 'print-preview', html: printPageSVG(pages[0], kit.images || {}, { title: kit.name, scale: kit.scale, lite: true }) }) : null,
    h('div', { class: 'sticker-paper', role: 'group', 'aria-label': 'Paper' }, Object.keys(PAPERS).map(pick)),
    h('div', { class: 'meta' }, `${codes.join(' ')} on ${pages.length} page${pages.length === 1 ? '' : 's'}. Print at 100 %, not "fit to page"${pages.some((pg) => pg.stickers) ? '; the sticker pages go on sticker paper' : ''}.`),
    oversize.length ? h('div', { class: 'meta warn' }, `${[...new Set(oversize.map((it) => it.code))].join(', ')} won't fit on ${PAPERS[paper].name}: print on bigger paper or cut ${oversize.length > 1 ? 'them' : 'it'} plain.`) : null);
}
