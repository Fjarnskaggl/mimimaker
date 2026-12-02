// Procedural print-then-cut textures: wood planks, tiles, brick, wallpaper
// and book spines, plus raw material finishes (chipboard, basswood, card,
// felt, clear sheet) for parts that aren't printed. Pure functions (no DOM): shapes are in millimetres on the
// printed sheet, pattern sizes are real-world centimetres divided by the kit
// scale (1:N), and a seed makes every texture reproducible.
//
// textureSVG() gives a standalone SVG for print sheets (T3) and for the 3D
// viewer to rasterise, so what you see in 3D is what prints.

/** Small fast seeded PRNG (mulberry32). */
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
// colours can come from a kit (kit.look.textures): never markup in the SVG
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- generators
// Each gets ({ width, height, mm, r, p, more }) and returns shapes after the
// background. Every loop also asks more(): false once the texture has done
// MAX_TEXTURE_WORK steps (about one per shape), so no box or pattern size can
// make it run on and on (a part stretched kilometres wide by a far-off
// opening, a 0 mm pattern). Real parts stay far below it.
export const MAX_TEXTURE_WORK = 50000;

function woodPlanks({ width, height, mm, r, p, more }) {
  const pitch = mm(p.plankWidth), L = mm(p.boardLength), gap = p.gap;
  const shapes = [];
  let off = r() * L;
  for (let y = 0; y < height && more(); y += pitch) {
    // shift each row's joints 30–70 % of a board so neighbours never line up
    off = (off + L * (0.3 + 0.4 * r())) % L;
    for (let x = -off; x < width && more(p.grain ? 4 : 1); x += L) {
      const fill = pick(r, p.colors);
      shapes.push({ type: 'rect', x, y, w: L - gap, h: pitch - gap, fill });
      if (p.grain) {
        for (let g = 0; g < 3; g++) {
          const gy = y + (pitch - gap) * (0.2 + 0.6 * r());
          const x0 = x + (L - gap) * 0.1 * r(), x1 = x + (L - gap) * (0.6 + 0.4 * r());
          const bow = (r() - 0.5) * (pitch - gap) * 0.3;
          shapes.push({ type: 'path', d: `M${f(x0)} ${f(gy)}Q${f((x0 + x1) / 2)} ${f(gy + bow)} ${f(x1)} ${f(gy)}`, stroke: shade(fill, 0.82), width: Math.max(0.08, pitch * 0.02) });
        }
      }
    }
  }
  return shapes;
}

function tiles({ width, height, mm, r, p, more }) {
  const pitch = mm(p.tileSize), g = p.grout;
  const shapes = [];
  for (let j = 0; j * pitch < height && more(); j++) {
    for (let i = 0; i * pitch < width && more(); i++) {
      const alt = p.checker && (i + j) % 2;
      shapes.push({ type: 'rect', x: i * pitch + g / 2, y: j * pitch + g / 2, w: pitch - g, h: pitch - g, fill: alt ? p.colors[1] : p.colors[0], opacity: p.checker ? 1 : 0.9 + 0.1 * r() });
    }
  }
  return shapes;
}

function brick({ width, height, mm, r, p, more }) {
  const courseH = mm(p.brickHeight + p.mortar), len = mm(p.brickLength + p.mortar);
  const bh = mm(p.brickHeight), bl = mm(p.brickLength);
  const bricks = p.colors.slice(0, -1);
  const shapes = [];
  for (let c = 0; c * courseH < height && more(); c++) {
    const offset = c % 2 ? len / 2 : 0;
    for (let k = 0; k * len - offset < width && more(); k++) {
      shapes.push({ type: 'rect', x: k * len - offset, y: c * courseH, w: bl, h: bh, fill: pick(r, bricks) });
    }
  }
  return shapes;
}

function stripes({ width, height, mm, p, more }) {
  const sw = mm(p.stripeWidth);
  const shapes = [];
  for (let x = sw; x < width && more(); x += 2 * sw) shapes.push({ type: 'rect', x, y: 0, w: sw, h: height, fill: p.colors[1] });
  return shapes;
}

function sprig({ width, height, mm, r, p, more }) {
  const pitch = mm(p.repeat), s = pitch * 0.32;
  const shapes = [];
  for (let j = 0; j * pitch < height + pitch && more(); j++) {
    for (let i = 0; i * pitch < width + pitch && more(); i++) {
      // half-drop repeat with a little jitter, so it reads as hand-printed
      const x = i * pitch + (r() - 0.5) * pitch * 0.15;
      const y = j * pitch + (i % 2 ? pitch / 2 : 0) + (r() - 0.5) * pitch * 0.15;
      const angle = (r() - 0.5) * 50;
      if (x > width + s || y > height + s) continue;
      shapes.push({ type: 'use', motif: true, symbol: 'sprig', x, y, angle, size: s });
    }
  }
  return shapes;
}

// Motifs drawn once in unit coordinates (about −1…1), placed with <use>.
const fuzzPath = 'M-0.8 0.1Q-0.3 -0.5 0.1 0Q0.5 0.5 0.9 -0.1M-0.5 0.6Q0 0.1 0.6 0.5M-0.4 -0.6Q0.1 -0.2 0.5 -0.7';
const SYMBOLS = {
  fuzz: (p) => `<path d="${fuzzPath}" fill="none" stroke="${esc(p.colors[1])}" stroke-width="0.12" stroke-linecap="round"/>`,
  fuzzLight: (p) => `<path d="${fuzzPath}" fill="none" stroke="${esc(p.colors[2])}" stroke-width="0.12" stroke-linecap="round"/>`,
  sprig: (p) => `<path d="M0 0.9Q0.1 0.2 0 -0.5M0 0.3Q0.6 0.2 0.7 -0.2Q0.3 0 0 0.3M0 0Q-0.6 -0.1 -0.6 -0.5Q-0.2 -0.3 0 0" fill="${esc(p.colors[1])}" stroke="${esc(p.colors[1])}" stroke-width="0.08" stroke-linecap="round"/>`
    + `<circle cx="0" cy="-0.65" r="0.2" fill="${esc(p.colors[2])}"/>`,
};

// The same motifs as structured shapes (unit coordinates, absolute M L H V Q C Z
// paths and circles) for renderers that can't draw SVG strings, such as the
// print-then-cut PDF (#53). Keep these in step with SYMBOLS above.
const SYMBOL_SHAPES = {
  fuzz: (p) => [{ type: 'path', d: fuzzPath, stroke: p.colors[1], width: 0.12 }],
  fuzzLight: (p) => [{ type: 'path', d: fuzzPath, stroke: p.colors[2], width: 0.12 }],
  sprig: (p) => [
    { type: 'path', d: 'M0 0.9Q0.1 0.2 0 -0.5M0 0.3Q0.6 0.2 0.7 -0.2Q0.3 0 0 0.3M0 0Q-0.6 -0.1 -0.6 -0.5Q-0.2 -0.3 0 0', fill: p.colors[1], stroke: p.colors[1], width: 0.08 },
    { type: 'circle', cx: 0, cy: -0.65, r: 0.2, fill: p.colors[2] },
  ],
};

/**
 * A motif placed by `use` shapes, as [{ type: 'path', d, fill?, stroke?, width? }
 * | { type: 'circle', cx, cy, r, fill }] in unit coordinates (about −1…1).
 */
export function symbolShapes(name, params) {
  const make = SYMBOL_SHAPES[name];
  if (!make) throw new Error(`Unknown symbol "${name}"`);
  return make(params);
}

function bookSpines({ width, height, mm, r, p, more }) {
  const shapes = [];
  let x = r() * mm(p.minWidth) * 0.5;
  while (more(3)) {
    const w = mm(p.minWidth + (p.maxWidth - p.minWidth) * r());
    if (x + w > width) break;
    const h = height * (0.65 + 0.35 * r());
    const fill = pick(r, p.colors.slice(1));
    shapes.push({ type: 'rect', spine: true, x, y: height - h, w, h, fill });
    if (r() < 0.7) { // gilt bands near the top and bottom
      const band = Math.max(0.15, h * 0.03);
      shapes.push({ type: 'rect', x, y: height - h * 0.86, w, h: band, fill: p.band });
      shapes.push({ type: 'rect', x, y: height - h * 0.16, w, h: band, fill: p.band });
    }
    x += w + (r() < 0.15 ? mm(0.3) : 0);
  }
  return shapes;
}

// ----------------------------------------------------- raw material finishes
// How an unprinted part looks: the board or card it is cut from. Sizes are
// real mm on the material (not scaled), and each is drawn to repeat on a
// small tile in the 3D view. colors: [material, darker, lighter].

// Calls emit(x, y) for (x, y) and each whole-tile shift of it that still
// reaches into the box, so a shape cut off at one edge carries on at the
// opposite one and the tile repeats without a seam.
function wrapped(width, height, x, y, [x0, y0, x1, y1], emit) {
  for (const dx of [0, -width, width]) for (const dy of [0, -height, height]) {
    if (x + dx + x1 > 0 && x + dx + x0 < width && y + dy + y1 > 0 && y + dy + y0 < height) emit(x + dx, y + dy);
  }
}

function chipboard({ width, height, r, p, more }) {
  const shapes = [];
  const n = Math.round((width * height) / 22);
  for (let i = 0; i < n && more(); i++) {
    const w = 0.25 + r() * (r() < 0.15 ? 1.1 : 0.45), h = w * (0.4 + 0.6 * r());
    const fill = r() < 0.6 ? p.colors[1] : p.colors[2], opacity = Math.round(50 + 45 * r()) / 100;
    wrapped(width, height, r() * width, r() * height, [0, 0, w, h], (x, y) => shapes.push({ type: 'rect', x, y, w, h, fill, opacity }));
  }
  return shapes;
}

function woodGrain({ width, height, r, p, more }) {
  const shapes = [];
  // a couple of soft growth bands, then fine wavy grain lines across the width
  for (let k = 0; k < 3; k++) {
    const h = height * (0.04 + 0.08 * r());
    wrapped(width, height, 0, r() * height, [0, 0, width, h], (x, y) => shapes.push({ type: 'rect', x, y, w: width, h, fill: p.colors[2], opacity: 0.45 }));
  }
  const waves = Math.max(1, Math.min(MAX_TEXTURE_WORK, Math.round(width / 30))); // whole waves, so the tile repeats across
  const step = width / (waves * 2);
  const gaps = [];
  for (let y = 0; y < height && more();) { const g = 0.6 + r() * 1.1; gaps.push(g); y += g; }
  const k = height / gaps.reduce((a, b) => a + b, 0); // stretch the spacing to fill the tile exactly
  let y0 = 0;
  for (const g of gaps) {
    const amp = 0.15 + r() * 0.35, stroke = r() < 0.75 ? p.colors[1] : p.colors[2], w = 0.08 + r() * 0.14;
    wrapped(width, height, 0, y0, [0, -2 * amp - w, width, 2 * amp + w], (x, y) => {
      let d = `M0 ${f(y)}`;
      for (let i = 0; i < waves * 2 && more(); i++) d += `Q${f(step * (i + 0.5))} ${f(y + (i % 2 ? -amp : amp) * 2)} ${f(step * (i + 1))} ${f(y)}`;
      shapes.push({ type: 'path', d, stroke, width: w });
    });
    y0 += g * k;
  }
  return shapes;
}

function cardFibre({ width, height, r, p, more }) {
  const shapes = [];
  const n = Math.round((width * height) / 30);
  for (let i = 0; i < n && more(); i++) {
    const a = r() * Math.PI, l = 0.6 + r() * 1.6;
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    const stroke = r() < 0.5 ? p.colors[1] : p.colors[2];
    wrapped(width, height, r() * width, r() * height, [-l, -l, l, l], (x, y) => shapes.push({
      type: 'path', d: `M${f(x)} ${f(y)}Q${f(x + dx / 2 + dy * 0.2)} ${f(y + dy / 2 - dx * 0.2)} ${f(x + dx)} ${f(y + dy)}`, stroke, width: 0.07,
    }));
  }
  return shapes;
}

function felt({ width, height, r, more }) {
  const shapes = [];
  const n = Math.round((width * height) / 26);
  for (let i = 0; i < n && more(); i++) {
    const symbol = r() < 0.5 ? 'fuzz' : 'fuzzLight', angle = Math.round(r() * 360), size = Math.round(12 + r() * 12) / 10;
    wrapped(width, height, r() * width, r() * height, [-size, -size, size, size], (x, y) => shapes.push({ type: 'use', motif: true, symbol, x, y, angle, size }));
  }
  return shapes;
}

function clearSheet({ width, height, r, p, more }) {
  const shapes = [];
  // faint diagonal sheen streaks, like light on clear plastic; on a square
  // tile the 45° streaks line up across every edge
  const streak = (x, w, opacity) => shapes.push({ type: 'path', d: `M${f(x)} ${f(height)}L${f(x + height)} 0L${f(x + height + w)} 0L${f(x + w)} ${f(height)}Z`, fill: p.colors[2], opacity });
  for (let x = r() * 10; x < width && more(4); x += 6 + r() * 14) {
    const w = 0.8 + r() * 3, opacity = Math.round(35 + 30 * r()) / 100;
    for (let k = -2; k <= 1; k++) if (x + k * width < width && x + k * width + height + w > 0) streak(x + k * width, w, opacity);
  }
  for (let i = 0; i < 6; i++) {
    const l = 2 + r() * 6;
    wrapped(width, height, r() * width, r() * height, [0, -l, l, 0], (x, y) => shapes.push({ type: 'path', d: `M${f(x)} ${f(y)}L${f(x + l)} ${f(y - l)}`, stroke: p.colors[1], width: 0.06 }));
  }
  return shapes;
}

// Printed decor for painted parts (the picture in a frame, a TV screen, paper
// handles): original art, drawn to the part's own box rather than repeated.

// A small landscape: sky, a sun, two or three rows of hills, seeded
function picture({ width, height, r, p }) {
  const shapes = [];
  const sun = Math.min(width, height) * (0.09 + 0.05 * r());
  const sx = width * (0.2 + 0.6 * r()), sy = height * (0.2 + 0.15 * r());
  const k = 0.5523 * sun;
  shapes.push({ type: 'path', fill: p.colors[1], d: `M${f(sx + sun)} ${f(sy)}C${f(sx + sun)} ${f(sy + k)} ${f(sx + k)} ${f(sy + sun)} ${f(sx)} ${f(sy + sun)}C${f(sx - k)} ${f(sy + sun)} ${f(sx - sun)} ${f(sy + k)} ${f(sx - sun)} ${f(sy)}C${f(sx - sun)} ${f(sy - k)} ${f(sx - k)} ${f(sy - sun)} ${f(sx)} ${f(sy - sun)}C${f(sx + k)} ${f(sy - sun)} ${f(sx + sun)} ${f(sy - k)} ${f(sx + sun)} ${f(sy)}Z` });
  const rows = 2 + Math.floor(r() * 2);
  for (let i = 0; i < rows; i++) {
    const base = height * (0.5 + 0.17 * i + 0.05 * r());
    const top = base - height * (0.08 + 0.12 * r());
    const peak = width * r();
    shapes.push({ type: 'path', fill: p.colors[2 + (i % (p.colors.length - 2))], d: `M0 ${f(base)}Q${f(peak)} ${f(2 * top - base)} ${f(width)} ${f(base - height * 0.04 * (r() - 0.5))}L${f(width)} ${f(height)}L0 ${f(height)}Z` });
  }
  return shapes;
}

// A switched-off screen: dark glass with a faint sheen across one corner
function screen({ width, height, p }) {
  return [{ type: 'path', fill: p.colors[1], opacity: 0.35, d: `M${f(width * 0.55)} 0L${f(width)} 0L${f(width)} ${f(height * 0.45)}Z` }];
}

// Brushed brass: bands of light and dark along the long side
function brass({ width, height, r, p, more }) {
  const shapes = [];
  const along = width >= height, L = along ? height : width;
  for (let a = 0; a < L && more(); a += L / 6) {
    const band = (L / 6) * (0.4 + 0.5 * r());
    shapes.push(along ? { type: 'rect', x: 0, y: a, w: width, h: band, fill: pick(r, p.colors.slice(1)), opacity: 0.6 } : { type: 'rect', x: a, y: 0, w: band, h: height, fill: pick(r, p.colors.slice(1)), opacity: 0.6 });
  }
  return shapes;
}

// ------------------------------------------------------------------ registry
export const TEXTURES = [
  { id: 'wood-planks', name: 'Wood planks', kind: 'floor', gen: woodPlanks,
    params: { plankWidth: 12, boardLength: 120, gap: 0.15, grain: true, colors: ['#a5764a', '#b6875a', '#93653d', '#aa7b4c'] } },
  { id: 'tiles', name: 'Tiles', kind: 'floor', gen: tiles,
    params: { tileSize: 15, grout: 0.3, checker: false, colors: ['#efe9dd', '#3b4a52', '#c4bcae'] } },
  { id: 'brick', name: 'Brick', kind: 'wall', gen: brick,
    params: { brickLength: 21.5, brickHeight: 6.5, mortar: 1, colors: ['#a4553d', '#94493a', '#b4654a', '#8a4636', '#d8cfc0'] } },
  { id: 'wallpaper-stripes', name: 'Striped wallpaper', kind: 'wall', gen: stripes,
    params: { stripeWidth: 4, colors: ['#efe3cf', '#d8b9a0'] } },
  { id: 'wallpaper-sprig', name: 'Sprig wallpaper', kind: 'wall', gen: sprig,
    params: { repeat: 10, colors: ['#f1e8d6', '#7d9a6b', '#d9826b'] } },
  { id: 'book-spines', name: 'Book spines', kind: 'decor', gen: bookSpines,
    params: { minWidth: 2, maxWidth: 5, band: '#d9c48a', colors: ['#3a2a20', '#7a2e2e', '#2f4a6b', '#3d5e3a', '#8a6a3a', '#5a3d5e', '#c9b48a', '#2a2a2a'] } },
  { id: 'picture', name: 'Printed picture', kind: 'decor', gen: picture,
    params: { colors: ['#cfe0e4', '#f0c060', '#9cb58a', '#6f9468', '#4f7458'] } },
  { id: 'screen', name: 'Screen', kind: 'decor', gen: screen,
    params: { colors: ['#1f2427', '#8a99a3'] } },
  { id: 'brass', name: 'Brass', kind: 'decor', gen: brass,
    params: { colors: ['#b8924a', '#d8b56c', '#9a7638'] } },
  // raw material finishes (kind 'material'): what unprinted parts look like in 3D
  { id: 'chipboard', name: 'Chipboard', kind: 'material', gen: chipboard, tile: 40,
    params: { colors: ['#b8956a', '#8f6f48', '#d4b68c'] } },
  { id: 'wood-grain', name: 'Basswood grain', kind: 'material', gen: woodGrain, tile: 60,
    params: { colors: ['#e6d2a6', '#c9ae7c', '#f1e2c0'] } },
  { id: 'card-fibre', name: 'Cardstock', kind: 'material', gen: cardFibre, tile: 40,
    params: { colors: ['#f3efe4', '#ddd6c6', '#fbf9f3'] } },
  { id: 'felt', name: 'Felt', kind: 'material', gen: felt, tile: 30,
    params: { colors: ['#9db592', '#879f7c', '#b4c9aa'] } },
  { id: 'clear-sheet', name: 'Clear sheet', kind: 'material', gen: clearSheet, tile: 60,
    params: { colors: ['#dff3f7', '#b9d6dc', '#ffffff'] } },
];
const byId = new Map(TEXTURES.map((t) => [t.id, t]));
/** Patterns a card piece can be printed in (item.pattern): the wallpaper and floor ones. */
export const PATTERN_TEXTURES = TEXTURES.filter((t) => t.kind === 'wall' || t.kind === 'floor').map((t) => t.id);

/**
 * Shapes for a texture over a width × height mm box.
 * @returns {{width, height, shapes: Array}} first shape is the full background
 */
export function textureShapes(id, { width, height, scale = 12, seed = 1, params = {} } = {}) {
  const t = byId.get(id);
  if (!t) throw new Error(`Unknown texture "${id}"`);
  const p = { ...t.params, ...params };
  const mm = (cm) => (cm * 10) / scale;
  const bgColor = id === 'wood-planks' ? shade(p.colors[0], 0.55) : p.colors[id === 'tiles' || id === 'brick' ? p.colors.length - 1 : 0];
  let budget = MAX_TEXTURE_WORK;
  const more = (steps = 1) => (budget -= steps) >= 0;
  const shapes = t.gen({ width, height, mm, r: rng(seed * 2654435761 + 1), p, more })
    .filter((s) => s.type !== 'rect' || (s.x < width && s.y < height && s.x + s.w > 0 && s.y + s.h > 0));
  return { width, height, params: p, shapes: [{ type: 'rect', background: true, x: 0, y: 0, w: width, h: height, fill: bgColor }, ...shapes] };
}

const f = (n) => String(+n.toFixed(3));

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Standalone SVG (mm units), clipped to its box. */
export function textureSVG(id, opts = {}) {
  const { width, height, scale = 12, seed = 1, params = {} } = opts;
  const { shapes, params: p } = textureShapes(id, { width, height, scale, seed, params });
  const cid = `tx-${id}-${hash(JSON.stringify([width, height, scale, seed, params]))}`;
  const used = [...new Set(shapes.filter((s) => s.type === 'use').map((s) => s.symbol))];
  const symbols = used.map((name) => `<g id="${cid}-${name}">${SYMBOLS[name](p)}</g>`).join('');
  const body = shapes.map((s) => {
    if (s.type === 'rect') return `<rect x="${f(s.x)}" y="${f(s.y)}" width="${f(s.w)}" height="${f(s.h)}" fill="${esc(s.fill)}"${s.opacity != null && s.opacity < 1 ? ` fill-opacity="${f(s.opacity)}"` : ''}/>`;
    if (s.type === 'use') return `<use href="#${cid}-${s.symbol}" transform="translate(${f(s.x)} ${f(s.y)}) rotate(${f(s.angle)}) scale(${f(s.size)})"/>`;
    const op = s.opacity != null && s.opacity < 1 ? ` opacity="${f(s.opacity)}"` : '';
    return `<path d="${s.d}" fill="${esc(s.fill || 'none')}"${s.stroke ? ` stroke="${esc(s.stroke)}" stroke-width="${f(s.width)}" stroke-linecap="round"` : ''}${op}/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}mm" height="${f(height)}mm" viewBox="0 0 ${f(width)} ${f(height)}">`
    + `<defs>${symbols}<clipPath id="${cid}"><rect x="0" y="0" width="${f(width)}" height="${f(height)}"/></clipPath></defs>`
    + `<g clip-path="url(#${cid})">${body}</g></svg>`;
}
