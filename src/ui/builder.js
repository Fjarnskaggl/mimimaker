// The piece builder: make your own piece in the Pieces drawer. Three tabs —
// Shape (what it is and how big), Stickers (pictures on its faces, on the
// unfolded net) and Save (its checks, then My pieces or the room). It edits a
// draft; nothing reaches the kit until Save, which hands the draft and its
// pictures to the app.

import { h } from './dom.js';
import { numberField } from './fields.js';
import {
  CUSTOM_SHAPES, OUTLINES, STICKER_FITS, SIZE_RANGE, customFaces, customNet, customSizeKeys, newCustomPiece,
  stickerDpi, stickerShape, dpiVerdict, imageIdFor, MAX_IMAGE_CHARS, traceAlpha,
} from '../pieces/custom.js';
import { stickerImageRects } from '../export/stickers.js';

const SHAPES = {
  flat: ['Flat', 'A sign, picture, rug or cut-out: one layer of card.'],
  block: ['Block', 'A box with six faces: crates, cabinets, books.'],
  round: ['Round', 'A tin, pot or stool: a strip of card round two caps.'],
  cutout: ['Cutout', 'Cut round a picture: a standee, a plant, a pet.'],
};
const OUTLINE_NAMES = { rect: 'Rectangle', arch: 'Arch', oval: 'Oval' };
const FIT_NAMES = { fill: 'Fill', fit: 'Fit', repeat: 'Repeat' };
const FACE_NAMES = { front: 'Front', back: 'Back', left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom', side: 'Side' };
const SIZE_NAMES = { w: 'Width', d: 'Depth', h: 'Height' };
/** Pictures are shrunk to this many pixels on their long side: plenty for a miniature's stickers. */
export const PICTURE_MAX_PX = 1200;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * A picture file as { id, src, w, h, name }: shrunk to PICTURE_MAX_PX, kept
 * as PNG when it has see-through parts and as JPEG when it hasn't.
 */
export async function readPicture(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Pick a PNG, JPEG or WebP picture.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That picture couldn't be opened."));
      i.src = url;
    });
    const k = Math.min(1, PICTURE_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), hgt = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = hgt;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, w, hgt);
    let alpha = false;
    const px = g.getImageData(0, 0, w, hgt).data;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { alpha = true; break; }
    let src = alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88);
    // too big: a see-through picture is shrunk (a JPEG would lose its see-through parts), others squeezed harder
    for (let k2 = 0.8; alpha && src.length > MAX_IMAGE_CHARS && k2 > 0.2; k2 -= 0.15) {
      const d = document.createElement('canvas');
      d.width = Math.max(1, Math.round(w * k2)); d.height = Math.max(1, Math.round(hgt * k2));
      d.getContext('2d').drawImage(c, 0, 0, d.width, d.height);
      src = d.toDataURL('image/png');
      if (src.length <= MAX_IMAGE_CHARS) return { id: imageIdFor(src), src, w: d.width, h: d.height, name: String(file.name || 'picture').replace(/\.[a-z0-9]+$/i, '').slice(0, 60) };
    }
    if (src.length > MAX_IMAGE_CHARS) src = c.toDataURL('image/jpeg', 0.75);
    if (src.length > MAX_IMAGE_CHARS) throw new Error('That picture is too big to keep.');
    const name = String(file.name || 'picture').replace(/\.[a-z0-9]+$/i, '').slice(0, 60);
    return { id: imageIdFor(src), src, w, h: hgt, name };
  } finally { URL.revokeObjectURL(url); }
}

/** A picture's alpha channel, shrunk to `max` cells on its long side, for traceAlpha. */
export async function pictureAlpha(src, max = 160) {
  const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error("That picture couldn't be opened.")); i.src = src; });
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k)), hgt = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = hgt;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, hgt);
  const px = g.getImageData(0, 0, w, hgt).data, alpha = new Uint8Array(w * hgt);
  for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3];
  return { alpha, w, h: hgt };
}

/** A cutout's picture with its traced outline over it, as SVG markup. */
function cutoutSVG(cp, im) {
  const t = cp.trace, [c0, c1, c2, c3] = t.crop;
  const W = 100, H = 100 * t.aspect;
  const kx = W / (c2 - c0), ky = H / (c3 - c1);
  const d = `M${t.pts.map(([u, v]) => `${r2(u * W)} ${r2((1 - v) * H)}`).join('L')}Z`;
  return `<svg viewBox="-4 -4 ${W + 8} ${r2(H + 8)}" role="img" aria-label="The outline it is cut along"><path class="cut-fill" d="${d}"/>`
    + `<image href="${im.src}" x="${r2(-c0 * kx)}" y="${r2(-c1 * ky)}" width="${r2(kx)}" height="${r2(ky)}" preserveAspectRatio="none"/><path class="cut-line" d="${d}"/></svg>`;
}

/** The unfolded net as SVG markup: every face, its sticker clipped to it, the selected one ringed. */
export function netSVG(cp, images, selected) {
  const net = customNet(cp);
  const pad = Math.max(net.w, net.h) * 0.02;
  const defs = [], body = [];
  net.faces.forEach((f, i) => {
    const s = cp.stickers[f.face], im = s && images[s.image];
    const cls = ['net-face', s ? 'has-sticker' : '', f.face === selected ? 'is-selected' : ''].filter(Boolean).join(' ');
    let pic = '';
    if (im) {
      defs.push(`<clipPath id="net-c${i}"><rect x="${r2(f.x)}" y="${r2(f.y)}" width="${r2(f.w)}" height="${r2(f.h)}"/></clipPath>`);
      pic = `<g clip-path="url(#net-c${i})">${stickerImageRects({ ...s, w: f.w, h: f.h }, im).map((r) => `<image href="${im.src}" x="${r2(f.x + r.x)}" y="${r2(f.y + r.y)}" width="${r2(r.w)}" height="${r2(r.h)}" preserveAspectRatio="none"/>`).join('')}</g>`;
    }
    body.push(`<g class="${cls}" data-face="${f.face}" role="button" tabindex="0" aria-pressed="${f.face === selected}" aria-label="${FACE_NAMES[f.face]}${s ? ', has a sticker' : ''}">`
      + `<rect class="net-card" x="${r2(f.x)}" y="${r2(f.y)}" width="${r2(f.w)}" height="${r2(f.h)}"/>${pic}`
      + `<rect class="net-edge" x="${r2(f.x)}" y="${r2(f.y)}" width="${r2(f.w)}" height="${r2(f.h)}"/>`
      + `<text x="${r2(f.x + f.w / 2)}" y="${r2(f.y + f.h / 2)}">${esc(FACE_NAMES[f.face])}</text></g>`);
  });
  const vb = `${r2(-pad)} ${r2(-pad)} ${r2(net.w + 2 * pad)} ${r2(net.h + 2 * pad)}`;
  return `<svg viewBox="${vb}" style="--u:${r2(Math.max(net.w, net.h) / 100)}" role="group" aria-label="Faces, unfolded"><defs>${defs.join('')}</defs>${body.join('')}</svg>`;
}

/**
 * The builder panel.
 *   kit       the kit on screen (read only: scale, materials, pictures)
 *   piece     the custom piece to edit, or null for a new one
 *   size      that piece's size in the room ({ w, d, h }), when edited from an item
 *   check     (draft, images) => { parts, warnings: [msg] } for the Save tab
 *   preview   (draft, images) => SVG markup of the piece
 *   onSave    (draft, images, { add }) => void
 *   onDelete  (id) => void (only offered for a saved piece)
 *   onBack    () => void, back to the library
 */
export function pieceBuilder({ kit, piece = null, size = null, check, preview, onSave, onDelete, onBack }) {
  const editing = !!piece;
  let draft = piece ? structuredClone(piece) : newCustomPiece('block');
  if (size) for (const k of customSizeKeys(draft)) if (Number.isFinite(size[k])) draft[k] = size[k];
  const pics = { ...(kit.images || {}) }; // the kit's pictures and any added here
  let tab = 'shape', face = customFaces(draft)[0], pick = Object.values(draft.stickers)[0]?.image || null, error = '';
  const alphas = new Map(); // picture id -> its alpha channel, for tracing a cutout again

  const root = h('div', { id: 'builder', class: 'builder' });
  const tabs = ['shape', 'stickers', 'save'];
  const TAB_NAMES = { shape: 'Shape', stickers: 'Stickers', save: 'Save' };
  const mm = (cm) => Math.round((cm * 10 / kit.scale) * 10) / 10;

  const chips = (label, options, current, onPick, attr) => h('div', { class: 'chips builder-chips', role: 'group', 'aria-label': label },
    options.map(([v, text]) => h('button', { type: 'button', class: 'chip', [attr]: v, 'aria-pressed': String(v === current), onclick: () => { if (v !== current) onPick(v); } }, text)));

  /** Change the shape or where it sits, keeping the name, sizes that still apply and stickers on faces it still has. */
  function reshape(shape, opts = {}) {
    const keep = shape === 'cutout' && draft.shape === 'cutout' ? { image: draft.image, trace: draft.trace } : {};
    const next = newCustomPiece(shape, { id: draft.id, label: draft.label, mat: shape === draft.shape ? draft.mat : undefined, outline: draft.outline, placement: draft.placement, stand: draft.stand, ...keep, ...opts });
    for (const k of customSizeKeys(next)) if (Number.isFinite(draft[k])) next[k] = draft[k];
    const faces = customFaces(next);
    for (const [f, st] of Object.entries(draft.stickers)) {
      if (!faces.includes(f) || next.stickers[f]) continue;
      const { crop, ...plain } = st; // a cutout's crop only fits a cutout's outline
      next.stickers[f] = crop && shape !== 'cutout' ? plain : st;
    }
    draft = next;
    if (!faces.includes(face)) face = faces[0];
    render();
    if (draft.shape === 'cutout' && draft.image && pics[draft.image] && !!draft.trace?.foot !== standsUp()) retrace();
  }
  const standsUp = () => draft.placement === 'floor' && draft.stand === 'up';

  /** Trace the cutout round its picture again (a standing one gets a foot for its tab). */
  async function retrace(previous = draft.image) {
    const id = draft.image;
    try {
      if (!alphas.has(id)) alphas.set(id, await pictureAlpha(pics[id].src));
      const a = alphas.get(id), t = traceAlpha(a.alpha, a.w, a.h, { foot: standsUp() });
      if (draft.image !== id) return;
      if (!t) { draft.image = previous; error = 'That picture is see-through all over: there is nothing to cut round.'; render(); return; }
      draft.trace = t;
      draft.stickers.front = { image: id, fit: 'fill', zoom: 1, x: 0.5, y: 0.5, crop: t.crop };
      error = '';
    } catch (err) { error = err.message; }
    render();
  }

  function shapeTab() {
    const sizeKeys = customSizeKeys(draft);
    return [
      h('div', { class: 'builder-shapes', role: 'group', 'aria-label': 'Shape' }, CUSTOM_SHAPES.map((s) => h('button', {
        type: 'button', class: 'builder-shape', 'data-shape': s, 'aria-pressed': String(draft.shape === s),
        onclick: () => { if (draft.shape !== s) reshape(s); },
      }, h('b', {}, SHAPES[s][0]), h('small', {}, SHAPES[s][1])))),
      h('label', { class: 'field' }, 'Name', h('input', { id: 'builder-name', type: 'text', maxlength: '60', value: draft.label, oninput: (e) => { draft.label = e.target.value; } })),
      draft.shape === 'cutout' ? cutoutSection() : null,
      draft.shape === 'flat' || draft.shape === 'cutout' ? [
        chips('Where it goes', [['wall', 'On a wall'], ['floor', 'On the floor']], draft.placement, (v) => reshape(draft.shape, { placement: v }), 'data-placement'),
        draft.placement === 'floor' ? chips('How it sits', [['up', 'Stands up'], ['lie', 'Lies flat']], draft.stand, (v) => reshape(draft.shape, { stand: v }), 'data-stand') : null,
        draft.shape === 'flat' ? chips('Outline', OUTLINES.map((o) => [o, OUTLINE_NAMES[o]]), draft.outline, (v) => { draft.outline = v; render(); }, 'data-outline') : null,
      ] : null,
      chips('Material', [['card', 'Card'], ['board', 'Board']], draft.mat, (v) => { draft.mat = v; render(); }, 'data-mat'),
      h('div', { class: sizeKeys.length >= 3 ? 'grid3' : 'grid2' }, sizeKeys.map((k) => {
        const field = numberField(SIZE_NAMES[k], draft[k], (v) => { draft[k] = v; refreshModel(); }, { min: SIZE_RANGE[0], max: SIZE_RANGE[1], step: 1, unit: 'cm' });
        field.dataset.size = k;
        return field;
      })),
      h('p', { class: 'hint builder-model' }, modelLine()),
    ];
  }
  function cutoutSection() {
    const input = h('input', {
      id: 'builder-cutout-picture', type: 'file', accept: 'image/png,image/webp,image/jpeg', class: 'sr-only',
      onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const p = await readPicture(file);
          pics[p.id] = { src: p.src, w: p.w, h: p.h, name: p.name };
          const previous = draft.image;
          draft.image = p.id;
          if (/^My (cut-out|box|sign|tin|piece)$/.test(draft.label.trim()) && p.name) { draft.label = p.name.slice(0, 60); const n = root.querySelector('#builder-name'); if (n) n.value = draft.label; }
          await retrace(previous);
          if (draft.image === p.id && !/^data:image\/png/.test(p.src)) error = 'This picture has no see-through background, so it is cut as a rectangle. A PNG cut out from its background traces round the shape.';
        } catch (err) { error = err.message; }
        render();
      },
    });
    const im = draft.image && pics[draft.image];
    return h('div', { class: 'builder-cutout', 'data-foot': String(!!draft.trace?.foot) }, // foot: traced for standing up
      im && draft.trace ? h('div', { class: 'builder-cutout-pic', html: cutoutSVG(draft, im) }) : null,
      h('p', { class: 'hint' }, im ? 'Cut along the dashed line. Pick another picture to change it.' : 'Pick a picture with a see-through background: the piece is cut round it, and the picture is printed as its sticker.'),
      h('label', { class: 'mm-btn mm-btn--sm' }, input, im ? 'Change picture' : 'Pick a picture'),
      error ? h('p', { class: 'hint warn', role: 'alert' }, error) : null);
  }
  const modelLine = () => `Real size, in cm. Cut at 1:${kit.scale}, it is ${customSizeKeys(draft).map((k) => mm(draft[k])).join(' × ')} mm.`;
  function refreshModel() {
    const el = root.querySelector('.builder-model');
    if (el) el.textContent = modelLine();
    const pv = root.querySelector('.builder-preview');
    if (pv) pv.innerHTML = safePreview();
  }

  /** The selected face's sticker at its model size, for the sharpness meter. */
  function faceSticker() {
    const s = draft.stickers[face];
    if (!s) return null;
    const p = { w: mm(draft.w ?? 0), d: mm(draft.d ?? 0), h: mm(draft.h ?? 0) };
    const shape = stickerShape(draft, face, p);
    return shape ? { ...s, ...shape } : null;
  }

  function putSticker(f, image) {
    const old = draft.stickers[f];
    const own = draft.shape === 'cutout' && f === 'front' && image === draft.image && draft.trace; // its own picture lines up with its outline
    draft.stickers[f] = own ? { image, fit: 'fill', zoom: 1, x: 0.5, y: 0.5, crop: draft.trace.crop } : { image, fit: old?.fit || 'fill', zoom: old?.zoom ?? 1, x: old?.x ?? 0.5, y: old?.y ?? 0.5 };
  }

  function stickersTab() {
    const picIds = Object.keys(pics);
    const input = h('input', {
      id: 'builder-picture', type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'sr-only',
      onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const p = await readPicture(file);
          pics[p.id] = { src: p.src, w: p.w, h: p.h, name: p.name };
          pick = p.id;
          error = '';
          if (!draft.stickers[face]) putSticker(face, p.id); // the face picked first gets it straight away
        } catch (err) { error = err.message; }
        render();
      },
    });
    const s = draft.stickers[face];
    const fs = faceSticker();
    const dpi = fs ? Math.round(stickerDpi(fs, pics[s.image])) : 0;
    const net = h('div', { class: 'builder-net', html: netSVG(draft, pics, face) });
    const choose = (f) => {
      face = f;
      if (!draft.stickers[f] && pick) putSticker(f, pick);
      render();
    };
    net.addEventListener('click', (e) => { const g = e.target.closest?.('[data-face]'); if (g) choose(g.dataset.face); });
    net.addEventListener('keydown', (e) => { const g = e.target.closest?.('[data-face]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(g.dataset.face); } });
    return [
      h('div', { class: 'builder-pics', role: 'group', 'aria-label': 'Pictures' },
        picIds.map((id) => h('button', {
          type: 'button', class: 'builder-pic', 'data-image': id, 'aria-pressed': String(id === pick), title: pics[id].name || 'Picture',
          onclick: () => { pick = id; putSticker(face, id); render(); },
        }, h('img', { src: pics[id].src, alt: pics[id].name || 'Picture' }))),
        h('label', { class: 'builder-pic builder-pic-add', title: 'Add a picture' }, input, '+', h('span', { class: 'sr-only' }, 'Add a picture'))),
      error ? h('p', { class: 'hint warn', role: 'alert' }, error) : null,
      h('p', { class: 'hint' }, picIds.length ? 'Pick a face on the net, then a picture to stick on it.' : 'Add a picture, then pick the faces it goes on.'),
      net,
      h('div', { class: 'builder-face' },
        h('strong', {}, FACE_NAMES[face]),
        s ? [
          chips('How it fills the face', STICKER_FITS.map((f) => [f, FIT_NAMES[f]]), s.fit, (v) => { s.fit = v; render(); }, 'data-fit'),
          h('label', { class: 'field' }, 'Zoom', h('input', { id: 'builder-zoom', type: 'range', min: '1', max: '4', step: '0.1', value: s.zoom, onchange: (e) => { s.zoom = Number(e.target.value); render(); } })),
          h('div', { class: 'grid2' },
            h('label', { class: 'field' }, 'Across', h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: s.x, onchange: (e) => { s.x = Number(e.target.value); render(); } })),
            h('label', { class: 'field' }, 'Down', h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: s.y, onchange: (e) => { s.y = Number(e.target.value); render(); } }))),
          h('p', { class: 'builder-dpi', 'data-verdict': dpiVerdict(dpi).toLowerCase() },
            h('b', {}, dpiVerdict(dpi)), ` · prints at ${dpi} dpi`, dpi < 150 ? '. Use a bigger picture or zoom out for a sharper sticker.' : ''),
          h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--quiet', 'data-action': 'remove-sticker', onclick: () => { delete draft.stickers[face]; render(); } }, 'Take the sticker off'),
        ] : h('p', { class: 'hint' }, 'No sticker on this face: it shows the card.')),
    ];
  }

  function saveTab() {
    const imgs = usedPics();
    let result;
    try { result = check(draft, imgs); } catch (e) { result = { parts: 0, warnings: [e.message], failed: true }; }
    const n = Object.keys(draft.stickers).length;
    const name = draft.label.trim();
    return [
      h('ul', { class: 'builder-checks' },
        h('li', { 'data-state': result.failed ? 'bad' : 'ok' }, result.failed ? "It can't be built yet." : `${result.parts} part${result.parts === 1 ? '' : 's'} to cut.`),
        h('li', { 'data-state': n ? 'ok' : 'info' }, n ? `${n} sticker${n === 1 ? '' : 's'} to print.` : 'No stickers: it is cut from plain card.'),
        ...result.warnings.map((w) => h('li', { 'data-state': 'warn' }, w)),
        name ? null : h('li', { 'data-state': 'warn' }, 'Give it a name.')),
      h('div', { class: 'builder-actions' },
        editing
          ? h('button', { type: 'button', class: 'mm-btn mm-btn--primary', 'data-action': 'save', disabled: !name || result.failed, onclick: () => save(false) }, 'Save changes')
          : [
            h('button', { type: 'button', class: 'mm-btn mm-btn--primary', 'data-action': 'save-add', disabled: !name || result.failed, onclick: () => save(true) }, 'Save and add to room'),
            h('button', { type: 'button', class: 'mm-btn', 'data-action': 'save', disabled: !name || result.failed, onclick: () => save(false) }, 'Save to My pieces')],
        editing ? h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--danger', 'data-action': 'delete-piece', onclick: () => onDelete(draft.id) }, 'Delete piece') : null),
    ];
  }
  const usedPics = () => Object.fromEntries([...Object.values(draft.stickers).map((s) => s.image), draft.image].filter((id) => id && pics[id]).map((id) => [id, pics[id]]));
  function save(add) {
    draft.label = draft.label.trim().replace(/[<>]/g, '') || 'My piece';
    onSave(structuredClone(draft), usedPics(), { add });
  }
  function safePreview() {
    try { return preview(draft, usedPics()) || ''; } catch { return ''; }
  }

  function render() {
    const focusKey = document.activeElement && root.contains(document.activeElement) ? focusId(document.activeElement) : null;
    const tabList = h('div', { class: 'builder-tabs', role: 'tablist', 'aria-label': 'Piece builder' },
      tabs.map((t) => h('button', {
        type: 'button', role: 'tab', id: `builder-tab-${t}`, 'aria-selected': String(t === tab), 'aria-controls': 'builder-panel', tabindex: t === tab ? '0' : '-1',
        onclick: () => { tab = t; render(); root.querySelector(`#builder-tab-${t}`)?.focus(); },
        onkeydown: (e) => {
          const i = tabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
          if (i !== tabs.indexOf(tab)) { e.preventDefault(); tab = tabs[(i + tabs.length) % tabs.length]; render(); root.querySelector(`#builder-tab-${tab}`)?.focus(); }
        },
      }, TAB_NAMES[t])));
    root.replaceChildren(
      h('div', { class: 'builder-head' },
        h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--quiet', 'data-action': 'back', onclick: onBack }, '← Pieces'),
        h('strong', {}, editing ? `Edit ${piece.label}` : 'Make your own')),
      h('div', { class: 'builder-preview', 'aria-hidden': 'true', html: safePreview() }),
      tabList,
      h('div', { id: 'builder-panel', class: 'builder-panel', role: 'tabpanel', 'aria-labelledby': `builder-tab-${tab}` },
        tab === 'shape' ? shapeTab() : tab === 'stickers' ? stickersTab() : saveTab()));
    if (focusKey) root.querySelector(focusKey)?.focus();
  }
  // keep focus on the control that was used when a re-render replaces it
  function focusId(el) {
    if (el.id) return `#${el.id}`;
    for (const a of ['data-shape', 'data-placement', 'data-stand', 'data-outline', 'data-mat', 'data-fit', 'data-image', 'data-face']) {
      const v = el.getAttribute?.(a);
      if (v) return `[${a}="${v}"]`;
    }
    return null;
  }

  render();
  return root;
}
