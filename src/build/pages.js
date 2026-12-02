// Assembly pages, one per piece, like a boxed kit's instructions: what the
// piece looks like finished, what it's made of, its parts laid out flat with
// their codes (the "parts tray"), its prints and the other parts to buy, then
// its build steps in a row. Used by the HTML guide (src/guide.js) and the
// PDF guide (src/build/pdfguide.js).

import { renderScene } from '../preview3d.js';
import { hardwareName } from '../hardware.js';
import { codeOf, partCode } from '../codes.js';
import { itemGroups } from './joints.js';
import { buildSteps } from './steps.js';
import { printItems } from '../export/printsheet.js';

/**
 * One page per piece that has build steps of its own:
 * [{ title, item, steps: [n], parts: [part], materials: [{ material, letters }],
 *    hardware: [rod], stickers: [sticker], prints: [print sheet item], picture: svg }]
 * in the order the pieces are built.
 */
export function piecePages(kit, compiled, steps = buildSteps(kit, compiled)) {
  const pages = [];
  let prints = [];
  try { prints = printItems(kit, compiled).filter((it) => it.fits); } catch (e) {
    console.warn('prints skipped:', e);
    // the stickers at least: the steps say to stick them on
    prints = (compiled.stickers || []).map((s) => ({ kind: 'sticker', code: s.id, name: s.face, group: s.group, part: { id: s.id, w: s.w, h: s.h, polys: s.polys }, sticker: s, fits: true }));
  }
  const letterOf = new Map();
  for (const s of compiled.sheets) for (const pl of s.placements) letterOf.set(pl.part.id, s.letter);
  const mats = new Map((compiled.usedMats || []).map((m) => [m.id, m]));
  for (const [g, { item }] of itemGroups(kit, compiled)) {
    // every build step of the piece, parts or not ("Join the fireplace" only glues its boxes together)
    const own = steps.filter((s) => s.group === g.title && s.kind !== 'place' && s.kind !== 'info');
    if (!own.some((s) => s.parts.length)) continue;
    const parts = compiled.parts.filter((p) => p.group === g.title);
    const materials = [];
    for (const p of parts) {
      let row = materials.find((r) => r.material.id === p.material);
      if (!row) materials.push(row = { material: mats.get(p.material) || { id: p.material, name: p.material, color: '#ccc' }, letters: [] });
      const L = letterOf.get(p.id);
      if (L && !row.letters.includes(L)) row.letters.push(L);
    }
    const index = kit.items.indexOf(item);
    const faces = compiled.faces3d.filter((f) => f.item === index && !f.glow);
    pages.push({
      title: g.title,
      item: index,
      steps: own.map((s) => s.n),
      parts,
      materials,
      hardware: (compiled.hardware || []).filter((h) => h.group === g.title),
      stickers: (compiled.stickers || []).filter((s) => s.group === g.title),
      prints: prints.filter((it) => it.group === g.title),
      picture: faces.length ? renderScene(faces, { yaw: -32, pitch: 26 }) /* the steps' own angle */ : null,
    });
  }
  pages.sort((a, b) => a.steps[0] - b.steps[0]);
  return pages;
}

const f2 = (v) => (Math.round(v * 100) / 100).toString();
const escText = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * The parts tray: every part laid flat, in code order, in rows no wider than
 * `maxW` mm, each with its code in a bubble under it. All at one scale, so
 * sizes compare. Returns { w, h, items: [{ part, x, y, bx, by }], r }.
 */
export function trayLayout(parts, { maxW = 160, gap = 5 } = {}) {
  const big = Math.max(...parts.map((p) => Math.max(p.w, p.h)), 1);
  // bubbles readable however small the tray is drawn: sized to the tray's width
  const first = layTray(parts, maxW, gap, Math.max(2.4, big * 0.07));
  return layTray(parts, maxW, gap, Math.max(2.4, big * 0.07, first.w * 0.032));
}

function layTray(parts, maxW, gap, r) {
  const sorted = [...parts].sort((a, b) => partCode(a).localeCompare(partCode(b), 'en', { numeric: true }));
  const rows = [];
  let row = null;
  for (const p of sorted) {
    const w = Math.max(p.w, 2 * r);
    if (!row || (row.w + w > maxW && row.items.length)) rows.push(row = { w: 0, h: 0, items: [] });
    row.items.push({ part: p, x: row.w + (w - p.w) / 2, slot: w });
    row.w += w + gap;
    row.h = Math.max(row.h, p.h);
  }
  const items = [];
  let y = 0, w = 0;
  for (const rw of rows) {
    for (const it of rw.items) {
      const by = y + rw.h + 2.2 * r;
      items.push({ part: it.part, x: it.x, y: y + (rw.h - it.part.h), bx: it.x + it.part.w / 2, by });
    }
    w = Math.max(w, rw.w - gap);
    y += rw.h + 4 * r + gap;
  }
  return { w, h: y - gap, items, r };
}

/** The parts tray as an SVG (mm units). */
export function partsTraySVG(parts, opts = {}) {
  const t = trayLayout(parts, opts);
  const ink = '#24190e';
  const body = t.items.map(({ part, x, y, bx, by }) => {
    const d = part.polys.map((ring) => 'M' + ring.map(([px, py]) => `${f2(x + px)} ${f2(y + py)}`).join('L') + 'Z').join('');
    const scores = (part.scores || []).map((s) => `M${f2(x + s[0][0])} ${f2(y + s[0][1])}L${f2(x + s[1][0])} ${f2(y + s[1][1])}`).join('');
    return `<g class="tray-part" data-part="${part.id}"><path d="${d}" fill="${escText(opts.color?.(part) || '#e8d3a6')}" fill-rule="evenodd" stroke="${ink}" stroke-width="${f2(t.r * 0.1)}"/>`
      + (scores ? `<path d="${scores}" fill="none" stroke="#c8336a" stroke-width="${f2(t.r * 0.08)}" stroke-dasharray="${f2(t.r * 0.4)} ${f2(t.r * 0.25)}"/>` : '')
      + `<line x1="${f2(bx)}" y1="${f2(y + part.h)}" x2="${f2(bx)}" y2="${f2(by - t.r)}" stroke="${ink}" stroke-width="${f2(t.r * 0.08)}"/>`
      + `<circle cx="${f2(bx)}" cy="${f2(by)}" r="${f2(t.r)}" fill="#ffffff" stroke="${ink}" stroke-width="${f2(t.r * 0.12)}"/>`
      + `<text x="${f2(bx)}" y="${f2(by)}" font-size="${f2(t.r * (partCode(part).length > 3 ? 0.78 : 0.95))}" font-family="IBM Plex Mono, ui-monospace, Menlo, monospace" font-weight="600" fill="${ink}" text-anchor="middle" dominant-baseline="central">${escText(partCode(part))}</text></g>`;
  }).join('');
  const m = t.r * 0.3;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="tray" viewBox="${f2(-m)} ${f2(-m)} ${f2(t.w + 2 * m)} ${f2(t.h + 2 * m)}" role="img" aria-label="Parts laid flat with their codes">${body}</svg>`;
}

/** "1.5 mm brass tube, 66 mm long (stem)": a bought part as the piece page lists it. */
export const otherPartText = (hw) => `${hardwareName(hw.stock, hw.d)}, ${Math.floor(hw.length + 1e-6)} mm long (${String(hw.name).toLowerCase()})`;

/**
 * A piece's prints as short lines for its page: "P1-P4 book spines",
 * "F6 picture", "S1 front sticker on K5". Runs of book spines are one line.
 */
export function printLines(pg, compiled) {
  const out = [];
  const spines = pg.prints.filter((it) => it.kind === 'print');
  if (spines.length) out.push({ code: spines.length > 1 ? `${spines[0].code}-${spines.at(-1).code}` : spines[0].code, text: 'book spines' });
  for (const it of pg.prints) {
    if (it.kind === 'part') out.push({ code: it.code, text: `${String(it.name).toLowerCase()}, printed` });
    else if (it.kind === 'sticker') out.push({ code: it.code, text: `${it.sticker.face} sticker${it.sticker.part != null ? ` on ${codeOf(compiled, it.sticker.part)}` : ''}` });
  }
  return out;
}
