// The assembly guide as a PDF (#91), for the creator bundle: the creator's
// handle and licence on the cover (no app branding, no watermark), the bill
// of materials, the parts list, and every build step with its exploded view.
// Built from the same steps, bill and pictures as the HTML guide, with the
// dependency-free writer in src/export/pdf.js.
//
//   guidePDF(kit, compiled, { creator, licence, remix?, paper? }) → Uint8Array

import { codeOf, partCode } from '../codes.js';
import { PdfCanvas, pdfDocument, MM } from '../export/pdf.js';
import { PAPER } from '../export/handcut.js';
import { renderScene } from '../preview3d.js';
import { ledRows, powerName } from '../ledmap.js';
import { formatMinutes } from '../make.js';
import { buildSteps, stepJointKinds } from './steps.js';
import { jointGraph } from './joints.js';
import { billOfMaterials, costText, totalText } from './bom.js';
import { faceParts } from './exploded.js';
import { calloutView, mirrorNotes, pieceViews } from './callouts.js';
import { otherPartText, piecePages, printLines, trayLayout } from './pages.js';
import { materialSheetCells } from '../guide.js';

const MARGIN = 15;
const PT = 25.4 / 72; // mm per point
// Helvetica (WinAnsi) has no €, ₹, ₩ or ł: spell them out rather than print "?"
const SPELL = { '€': 'EUR ', '₹': 'Rs ', '₩': 'KRW ', 'ł': 'l', '→': '->', '✓': 'v', '≥': '>= ', '≤': '<= ' };
const clean = (s) => String(s ?? '').replace(/[€₹₩ł→✓≥≤]/g, (c) => SPELL[c]).replace(/ {2,}/g, ' ');

/** Rough Helvetica advance per character, in mm, at `size` points. */
const charW = (size) => size * 0.56 * PT; // a little wide: capitals run past 0.5 em

/** Words wrapped to lines of at most `width` mm. */
export function wrap(str, width, size) {
  const max = Math.max(8, Math.floor(width / charW(size)));
  const out = [];
  for (const para of clean(str).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      let w = word;
      while (w.length > max) { // a single overlong word: break it
        if (line) { out.push(line); line = ''; }
        out.push(w.slice(0, max));
        w = w.slice(max);
      }
      if (!line) line = w;
      else if (line.length + 1 + w.length <= max) line += ` ${w}`;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}

const hex = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgb = (s) => {
  const m = /rgba?\(([^)]+)\)/.exec(s || '');
  return m ? m[1].split(',').slice(0, 3).map(Number) : hex(s);
};
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/** Draw one of our own renderScene SVGs into the box (x, y, w, h) mm, keeping its aspect. */
export function drawSVG(c, svg, x, y, w, h) {
  const vb = (svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 10 10').split(/\s+/).map(Number);
  const k = Math.min(w / vb[2], h / vb[3]);
  const ox = x + (w - vb[2] * k) / 2 - vb[0] * k, oy = y + (h - vb[3] * k) / 2 - vb[1] * k;
  const at = ([px, py]) => [ox + px * k, oy + py * k];
  for (const tag of (svg.replace(/<g class="callouts"[\s\S]*<\/g><\/svg>$/, '</svg>').match(/<path\b[^>]*>/g) || [])) {
    const d = attr(tag, 'd');
    const fill = rgb(attr(tag, 'fill'));
    if (!d || !fill) continue;
    const op = Number(attr(tag, 'fill-opacity') ?? 1);
    // The writer has no transparency. Nearly see-through faces (ghosted walls,
    // light halos) would hide what's behind them, so they're only outlined;
    // the rest are blended over white paper.
    if (/class="halo"/.test(tag)) continue; // night-glow halos need real transparency
    const ghost = op < 0.2;
    const [r, g, b] = fill.map((v) => 1 - op * (1 - v / 255));
    c.save();
    if (!ghost) {
      c.fillColor(r, g, b);
      for (const sub of d.split('M').filter(Boolean)) {
        const pts = sub.replace(/Z/g, '').split('L').map((p) => p.trim().split(/\s+/).map(Number));
        c.polyline(pts.map(([px, py]) => [ox + px * k, oy + py * k]), true);
      }
      c.fill();
    }
    const stroke = rgb(attr(tag, 'stroke'));
    if (stroke) {
      const sop = Number((attr(tag, 'stroke') || '').match(/rgba\([^)]*,\s*([\d.]+)\)/)?.[1] ?? 1);
      const [sr, sg, sb] = stroke.map((v) => 1 - sop * (1 - v / 255));
      c.strokeColor(sr, sg, sb).lineWidth(0.12);
      for (const sub of d.split('M').filter(Boolean)) {
        const pts = sub.replace(/Z/g, '').split('L').map((p) => p.trim().split(/\s+/).map(Number));
        c.polyline(pts.map(([px, py]) => [ox + px * k, oy + py * k]), true);
      }
      c.stroke();
    }
    c.restore();
  }
  return { at, k };
}

const INK = [0.141, 0.098, 0.055];
const MUTED = [0.42, 0.35, 0.27];
const KRAFT = [0.969, 0.945, 0.89];
const RED = [0.71, 0.2, 0.106];

/** A circle as a polygon (the writer has no curves). */
const ring = (x, y, r, n = 28) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / n), y + r * Math.sin((2 * Math.PI * i) / n)]);

/** A code bubble (K5) centred at x, y mm, r mm across. */
export function drawBubble(c, x, y, r, code, { fill = [1, 1, 1], ink = INK } = {}) {
  c.save().fillColor(...fill).strokeColor(...ink).lineWidth(Math.max(0.15, r * 0.12));
  c.polyline(ring(x, y, r), true);
  c.ops.push('B');
  // as big as fits: the code's width inside the circle, its height too
  const size = Math.min(9, (1.6 * r) / (code.length * 0.56 * PT), (1.25 * r) / PT);
  c.fillColor(...ink).text(x, y + size * PT * 0.35, size, code, { align: 'center' });
  c.restore();
}

/** The callouts of a calloutView layout, drawn over its picture placed by drawSVG. */
function drawCallouts(c, layout, { at, k }) {
  if (!layout) return;
  const r = Math.max(2, layout.r * k);
  for (const co of layout.callouts) {
    const [px, py] = at([co.x, co.y]), [bx, by] = at([co.bx, co.by]);
    c.save().strokeColor(...INK).lineWidth(0.18).moveTo(bx, by).lineTo(px, py).stroke().restore();
    c.save().fillColor(...INK); c.polyline(ring(px, py, 0.45, 10), true); c.fill(); c.restore();
    drawBubble(c, bx, by, r, co.code);
  }
}

/** A rounded-feel kraft panel (plain rectangle: the writer has no curves). */
const panel = (c, x, y, w, h) => c.save().fillColor(...KRAFT).rect(x, y, w, h).fill().restore();

/** Small uppercase label, as in the boxed-kit booklets. */
const label = (c, x, y, str) => c.save().fillColor(...MUTED).text(x, y, 7, str.toUpperCase()).restore();

/** Lines of wrapped text from (x, y); returns the y after them. */
function lines(c, str, x, y, width, size = 8, color = INK) {
  const lh = size * PT * 1.35;
  for (const line of wrap(str, width, size)) { y += lh; c.fillColor(...color).text(x, y - lh * 0.25, size, line); }
  return y;
}

/** The parts tray in a box: every part flat at one scale, with its code under it. */
function drawTray(c, tray, x, y, w, h, colorOf) {
  const k = Math.min(w / Math.max(tray.w, 1), h / Math.max(tray.h, 1));
  const ox = x + (w - tray.w * k) / 2, oy = y;
  const P = ([px, py]) => [ox + px * k, oy + py * k];
  for (const it of tray.items) {
    const col = hex(colorOf(it.part)) || [232, 211, 166];
    c.save().fillColor(...col.map((v) => v / 255)).strokeColor(...INK).lineWidth(0.15);
    for (const rg of it.part.polys) c.polyline(rg.map(([px, py]) => P([it.x + px, it.y + py])), true);
    c.ops.push('B*');
    c.restore();
    const [bx, by] = P([it.bx, it.by]);
    const [, ty] = P([0, it.y + it.part.h]);
    c.save().strokeColor(...INK).lineWidth(0.12).moveTo(bx, ty).lineTo(bx, by - Math.max(1.6, tray.r * k)).stroke().restore();
    drawBubble(c, bx, by, Math.max(1.6, tray.r * k), partCode(it.part));
  }
}

/** A flowing layout: text and blocks that start a new page when they don't fit. */
class Flow {
  constructor(W, H, footer) {
    this.W = W; this.H = H; this.footer = footer;
    this.pages = [];
    this.newPage();
  }
  get width() { return this.W - 2 * MARGIN; }
  newPage() {
    if (this.c) this.finish();
    this.c = new PdfCanvas(this.W, this.H);
    this.y = MARGIN;
  }
  finish() {
    const n = this.pages.length + 1;
    const room = Math.floor((this.width * 0.6) / charW(8));
    const name = this.footer.length + 10 > room ? `${this.footer.slice(0, Math.max(4, room - 13))}...` : this.footer;
    this.c.fillColor(0.45, 0.42, 0.4).text(this.W - MARGIN, this.H - 8, 8, `${name} · page ${n}`, { align: 'right' });
    this.pages.push(this.c.page());
    this.c = null;
  }
  room(h) { if (this.y + h > this.H - MARGIN - 6) this.newPage(); }
  /** Wrapped text; returns the height used. */
  text(str, { size = 9.5, x = MARGIN, width = this.width, color = [0.17, 0.14, 0.13], gap = 1.4, bold = false } = {}) {
    const lh = size * PT * 1.35;
    const lines = wrap(str, width, size);
    for (const line of lines) {
      this.room(lh);
      this.y += lh;
      if (bold) {
        // fill + thin stroke in the same colour: bold without a second font, and the text isn't doubled
        this.c.save().fillColor(...color).strokeColor(...color).lineWidth(size * 0.012);
        this.c.ops.push('2 Tr');
        this.c.text(x, this.y - lh * 0.25, size, line);
        this.c.ops.push('0 Tr');
        this.c.restore();
      } else this.c.fillColor(...color).text(x, this.y - lh * 0.25, size, line);
    }
    this.y += gap;
    return lines.length * lh + gap;
  }
  heading(str, size = 14) {
    this.room(size * PT * 1.35 + 12);
    this.y += 4;
    this.text(str, { size, bold: true, gap: 1 });
    this.c.strokeColor(0.9, 0.87, 0.83).lineWidth(0.4).moveTo(MARGIN, this.y).lineTo(this.W - MARGIN, this.y).stroke();
    this.y += 3;
  }
  /** Rows of columns at x offsets (mm from the margin); the first row is a header. */
  table(rows, cols, { size = 8.5 } = {}) {
    const lh = size * PT * 1.45;
    rows.forEach((row, i) => {
      const cells = row.map((cell, k) => wrap(cell, (cols[k + 1] ?? this.width) - cols[k] - 2, size));
      const h = Math.max(...cells.map((l) => l.length)) * lh + 1;
      this.room(h);
      const color = i === 0 ? [0.48, 0.42, 0.38] : [0.17, 0.14, 0.13];
      cells.forEach((lines, k) => lines.forEach((line, j) => {
        this.c.fillColor(...color).text(MARGIN + cols[k], this.y + (j + 1) * lh - lh * 0.25, size, line);
      }));
      this.y += h;
      this.c.strokeColor(0.9, 0.87, 0.83).lineWidth(0.2).moveTo(MARGIN, this.y).lineTo(this.W - MARGIN, this.y).stroke();
    });
    this.y += 3;
  }
}

export function guidePDF(kit, compiled, { creator = '', licence = '', remix = '', paper = 'a4' } = {}) {
  const [W, H] = PAPER[paper] || PAPER.a4;
  const { dims, parts, sheets, usedMats } = compiled;
  const title = clean(kit.name || 'My room');
  const steps = buildSteps(kit, compiled);
  const graph = jointGraph(kit, compiled);
  let owners = null;
  const views = new Map(), notes = new Map(); // by step: a piece page measures a step, then draws it
  const view = (n) => {
    if (!views.has(n)) {
      try { owners ||= faceParts(kit, compiled); views.set(n, calloutView(kit, compiled, steps, n, { graph, owners })); } catch (e) { console.warn('exploded view skipped:', e); views.set(n, null); }
    }
    return views.get(n);
  };
  const notesOf = (n) => {
    if (!notes.has(n)) { try { notes.set(n, mirrorNotes(compiled, steps, n)); } catch (e) { console.warn('mirror notes skipped:', e); notes.set(n, []); } }
    return notes.get(n);
  };
  let bom = null;
  try { bom = billOfMaterials(kit, compiled, steps); } catch (e) { console.warn('bill of materials skipped:', e); }

  const f = new Flow(W, H, title);

  // ---------------------------------------------------------------- cover
  f.y = MARGIN + 6;
  f.text(title, { size: 24, bold: true, gap: 2 });
  if (creator) f.text(`Designed by ${creator}${licence ? ` · ${licence}` : ''}`, { size: 12, gap: 1 });
  else if (licence) f.text(licence, { size: 12, gap: 1 });
  if (remix) f.text(`Remix of ${remix}`, { size: 10, color: [0.48, 0.42, 0.38] });
  f.text(`1:${kit.scale} miniature room kit · finished size ${dims.W.toFixed(0)} × ${dims.D.toFixed(0)} × ${dims.H.toFixed(0)} mm · ${parts.length} parts on ${sheets.length} sheet${sheets.length === 1 ? '' : 's'}`, { size: 10, color: [0.48, 0.42, 0.38] });
  if (bom) f.text(`${bom.difficulty.level} · about ${formatMinutes(bom.time.totalMin)} to make · about ${totalText(bom)}`, { size: 10, color: [0.48, 0.42, 0.38], gap: 4 });
  const heroH = Math.min(130, H - f.y - 90);
  drawSVG(f.c, renderScene(compiled.faces3d), MARGIN, f.y, f.width, heroH);
  f.y += heroH + 6;
  f.table([['Material', 'Thick', 'Sheets'], ...materialSheetCells(usedMats, sheets).map(({ m, text }) => [m.name, `${m.thickness} mm`, text])], [0, 95, 125]);

  // ------------------------------------------------------- what you need
  if (bom) {
    f.newPage();
    f.heading('Bill of materials');
    const row = (i) => [String(i.qty), i.name, i.note, costText(i.cost)];
    f.table([['Qty', 'Item', 'Note', 'Est. cost'], ...bom.sheets.map(row), ...bom.supplies.map(row), ...bom.lights.map(row),
      ['', 'Estimated total', '', totalText(bom)]], [0, 10, 78, 145]);
    f.text(`${bom.difficulty.level}: ${bom.difficulty.reasons.join(', ')}.`, { bold: true });
    f.text(`About ${formatMinutes(bom.time.totalMin)} in all: cutting ${formatMinutes(bom.time.cutMin)}, assembly ${formatMinutes(bom.time.assemblyMin)}, waiting for glue ${formatMinutes(bom.time.glueMin)}.`);
    f.text(bom.note, { size: 8, color: [0.48, 0.42, 0.38] });
  }

  // --------------------------------------------------------- parts list
  f.heading('Parts');
  f.table([['Code', 'Part', 'Group', 'Material'], ...parts.map((p) => [partCode(p), p.name, p.group, usedMats.find((m) => m.id === p.material)?.name || ''])], [0, 12, 82, 130]);

  // ----------------------------------------------------------- assembly
  f.newPage();
  f.heading('Assembly');
  const startY = f.y;
  const matOf = new Map(compiled.groups.map((g) => [g.title, g.material]));
  const metaOf = (st, inPage) => [
    inPage ? '' : matOf.get(st.group),
    st.parts.length ? `part${st.parts.length === 1 ? '' : 's'} ${st.parts.map((p) => codeOf(compiled, p)).join(', ')}` : '',
    stepJointKinds(st).join(', '),
    st.kind !== 'info' && st.cureMin ? `let the glue set ${st.cureMin} min` : '',
  ].filter(Boolean).join(' · ');
  const stepBadge = (x, y, n) => {
    f.c.fillColor(...INK).rect(x, y, 6.4, 6).fill();
    f.c.fillColor(1, 1, 1).text(x + 3.2, y + 4.3, 8.5, String(n), { align: 'center' });
  };
  const bang = (x, y, width, text) => {
    f.c.save().fillColor(...RED); f.c.polyline(ring(x + 2.6, y + 2.6, 2.6), true); f.c.fill(); f.c.restore();
    f.c.fillColor(1, 1, 1).text(x + 2.6, y + 4, 9, '!', { align: 'center' });
    return lines(f.c, text, x + 7, y - 0.6, width - 7, 7.5);
  };

  // a step on its own (the room, lights, placing pieces)
  const drawStep = (st) => {
    const v = st.kind === 'info' ? null : view(st.n);
    const meta = metaOf(st, false);
    const pic = v ? (st.kind === 'place' ? { w: 46, h: 34 } : { w: 62, h: 46 }) : null; // placing a piece needs only a small picture
    const textW = pic ? f.width - pic.w - 4 : f.width;
    // keep a step's heading, its picture and its first lines together
    f.room(Math.max(pic ? pic.h : 0, 22) + 4);
    const top = f.y;
    stepBadge(MARGIN, f.y + 0.4, st.n);
    f.text(st.title, { size: 11.5, x: MARGIN + 8, width: textW - 8, bold: true, gap: 0.6 });
    if (meta) f.text(meta, { size: 8, x: MARGIN + 8, width: textW - 8, color: MUTED, gap: 1 });
    if (pic && f.y >= top) drawCallouts(f.c, v.layout, drawSVG(f.c, v.svg, MARGIN + textW + 4, top, pic.w, pic.h));
    st.text.forEach((t, i) => f.text(`${i + 1}. ${t}`, { size: 9.5, x: MARGIN + 8, width: textW - 8, gap: 0.8 }));
    for (const note of notesOf(st.n)) { f.room(10); f.y = bang(MARGIN + 8, f.y, textW - 8, note.text) + 2; }
    if (pic && f.y < top + pic.h && f.y >= top) f.y = top + pic.h;
    f.y += 4;
  };

  // a piece's own page: picture, material list, parts tray, prints and other parts, then its steps two to a row
  const drawPiece = (pg, afterStep) => {
    if (!pg.steps.every((n) => views.has(n))) { // the piece's steps at one scale, so a part keeps its size from step to step
      try { owners ||= faceParts(kit, compiled); for (const [n, v] of pieceViews(kit, compiled, steps, pg.steps, { graph, owners })) views.set(n, v); } catch (e) { console.warn('piece views skipped:', e); }
    }
    const own = steps.filter((st) => pg.steps.includes(st.n));
    // an odd last step leaves half a row free: placing the piece in the room fills it
    const next = steps[steps.indexOf(own[own.length - 1]) + 1];
    if (own.length % 2 && next?.kind === 'place' && next.group === pg.title) { own.push(next); paired.add(next.n); }
    const cw = (f.width - 8) / 2, picH = 50;
    const cellH = (st) => {
      const t = wrap(st.title, cw - 10, 10.5).length * 10.5 * PT * 1.35;
      const m = wrap(metaOf(st, true), cw - 4, 7.5).length * 7.5 * PT * 1.35;
      const body = st.text.reduce((n, x, i) => n + wrap(`${i + 1}. ${x}`, cw - 4, 8.5).length, 0) * 8.5 * PT * 1.35;
      const notes = notesOf(st.n).reduce((n, note) => n + Math.max(6, wrap(note.text, cw - 11, 7.5).length * 7.5 * PT * 1.35) + 2, 0);
      return Math.max(t, 7.4) + m + picH + body + notes + 9;
    };
    // a new page for each piece, except straight after the Assembly heading (it would sit alone on its page)
    // or after a short step (placing the last piece) when the whole piece fits below it
    let needed = 16 + 58 + 5;
    for (let i = 0; i < own.length; i += 2) needed += Math.max(...own.slice(i, i + 2).map(cellH)) + 3;
    const fits = afterStep && f.y + needed <= f.H - MARGIN - 6;
    if (f.y > startY + 0.1 && !fits) f.newPage();
    else if (fits) f.y += 4;
    f.text(pg.title, { size: 18, bold: true, gap: 2 });
    const y0 = f.y, hb = 58, gap = 2;
    const ws = [34, 40, 72, f.width - 34 - 40 - 72 - 3 * gap];
    const xs = ws.map((_, i) => MARGIN + ws.slice(0, i).reduce((a, b) => a + b + gap, 0));
    ws.forEach((w, i) => panel(f.c, xs[i], y0, w, hb));
    if (pg.picture) drawSVG(f.c, pg.picture, xs[0] + 2, y0 + 2, ws[0] - 4, hb - 4);
    // material list
    label(f.c, xs[1] + 2.5, y0 + 5, 'Material list');
    let y = y0 + 7;
    for (const r of pg.materials) {
      const col = hex(r.material.color) || [200, 200, 200];
      f.c.save().fillColor(...col.map((v) => v / 255)).strokeColor(...INK).lineWidth(0.12).rect(xs[1] + 2.5, y + 1.2, 2.6, 2.6);
      f.c.ops.push('B'); f.c.restore();
      y = lines(f.c, `${r.material.name}${r.letters.length ? ` · sheet ${r.letters.join(', ')}` : ''}`, xs[1] + 6.5, y, ws[1] - 8, 7.5) + 1;
    }
    const cure = Math.max(0, ...steps.filter((st) => pg.steps.includes(st.n)).map((st) => st.cureMin || 0));
    if (cure) { label(f.c, xs[1] + 2.5, y + 4, 'Glue'); lines(f.c, `Let each joint set ${cure} min.`, xs[1] + 2.5, y + 5, ws[1] - 5, 7.5); }
    // parts tray
    const one = pg.materials.length === 1 && pg.materials[0].letters.length === 1;
    label(f.c, xs[2] + 2.5, y0 + 5, one ? `Parts · sheet ${pg.materials[0].letters[0]}` : 'Parts');
    const colorOf = new Map(usedMats.map((m) => [m.id, m.color]));
    drawTray(f.c, trayLayout(pg.parts), xs[2] + 3, y0 + 8, ws[2] - 6, hb - 11, (p) => colorOf.get(p.material));
    // prints and other parts
    const pls = printLines(pg, compiled);
    label(f.c, xs[3] + 2.5, y0 + 5, pls.length ? `Prints · sheet ${compiled.printLetter}` : 'Prints');
    y = lines(f.c, pls.length ? pls.map((l) => `${l.code} ${l.text}`).join('; ') : 'None for this piece.', xs[3] + 2.5, y0 + 6, ws[3] - 5, 7.5, pls.length ? INK : MUTED);
    label(f.c, xs[3] + 2.5, y + 4.5, 'Other parts');
    lines(f.c, pg.hardware.length ? pg.hardware.map(otherPartText).join('; ') : 'None for this piece.', xs[3] + 2.5, y + 5.5, ws[3] - 5, 7, pg.hardware.length ? INK : MUTED);
    f.y = y0 + hb + 5;

    // the steps, two to a row with » between
    const fullPage = f.H - 2 * MARGIN - 8;
    for (let i = 0; i < own.length; i += 2) {
      const pair = own.slice(i, i + 2);
      const rowH = Math.max(...pair.map(cellH));
      if (rowH > fullPage) { pair.forEach(drawStep); continue; } // too long for a row on one page: let the text flow
      f.room(rowH + 2);
      const ry = f.y;
      panel(f.c, MARGIN, ry, f.width, rowH);
      pair.forEach((st, j) => {
        const x = MARGIN + j * (cw + 8) + 2;
        if (j) f.c.fillColor(...MUTED).text(MARGIN + cw + 4, ry + rowH / 2, 16, '>>', { align: 'center' });
        stepBadge(x, ry + 2, st.n);
        let yy = Math.max(lines(f.c, st.title, x + 8, ry + 1.2, cw - 10, 10.5), ry + 8.6); // clear of the step number
        yy = lines(f.c, metaOf(st, true), x, yy, cw - 4, 7.5, MUTED) + 1;
        const v = view(st.n);
        if (v) drawCallouts(f.c, v.layout, drawSVG(f.c, v.svg, x, yy, cw - 4, picH));
        yy += picH + 1;
        st.text.forEach((t, k2) => { yy = lines(f.c, `${k2 + 1}. ${t}`, x, yy, cw - 4, 8.5); });
        for (const note of notesOf(st.n)) yy = Math.max(bang(x, yy + 1.5, cw - 4, note.text), yy + 6.5) + 1;
      });
      f.y = ry + rowH + 3;
    }
  };

  let pages = [];
  try { pages = piecePages(kit, compiled, steps); } catch (e) { console.warn('piece pages skipped:', e); }
  const pageOf = new Map();
  for (const pg of pages) for (const n of pg.steps) pageOf.set(n, pg);
  const shown = new Set(), paired = new Set();
  let afterPiece = false, afterStep = false;
  for (const st of steps) {
    const pg = pageOf.get(st.n);
    if (pg) {
      if (!shown.has(pg)) { shown.add(pg); drawPiece(pg, afterStep); afterPiece = true; afterStep = false; }
      continue;
    }
    if (paired.has(st.n)) continue; // drawn beside the piece's last step
    if (afterPiece) { f.y += 2; afterPiece = false; }
    drawStep(st);
    afterStep = true;
  }

  // ------------------------------------------------------------ lighting
  const rows = ledRows(compiled);
  if (rows.length) {
    f.heading('Lighting');
    f.text(`${rows.length} LED${rows.length === 1 ? '' : 's'} powered by a ${powerName(compiled.lighting).toLowerCase()}. The wire holes are already cut.`);
    f.table([['LED', 'Name', 'Mounted on', 'Colour', 'Lead needed'], ...rows.map((r) => [r.label, r.name || '-', r.where || '', r.color, `≥ ${r.leadCm} cm`])], [0, 14, 62, 110, 145]);
  }

  f.finish();
  return pdfDocument(f.pages, { title: clean(`${title}${creator ? ` by ${creator}` : ''} – assembly guide`) });
}
