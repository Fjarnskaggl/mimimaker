// The Stickers section of a catalogue piece's inspector: put a picture on a
// face of a piece in the room (a fridge door, a book's cover), choose how it
// fills the face, or take it off. The compiler lists the faces
// (compiled.stickerFaces) and sizes each sticker; pictures are kept in the kit.

import { h } from './dom.js';
import { section } from './fields.js';
import { readPicture } from './builder.js';
import { MAX_IMAGES, MAX_ITEM_STICKERS, STICKER_FITS, usedImages } from '../pieces/custom.js';

const FIT_NAMES = { fill: 'Fill', fit: 'Fit', repeat: 'Repeat' };
const picked = new WeakMap(); // item → the face its section has picked, kept across rebuilds

/**
 * o: { getKit, item, index, compiled, restructured, toast }. Null when the piece
 * has no face a sticker can go on.
 */
export function itemStickersSection({ getKit, item, index, compiled, restructured, toast }) {
  const kit = getKit();
  const faces = compiled?.stickerFaces?.[index] || [];
  if (!faces.length) return null;
  const has = item.stickers || {};
  const keys = faces.map((f) => f.key);
  let face = picked.get(item);
  if (!keys.includes(face)) face = keys.find((k) => has[k]) || (keys.includes('0:front') ? '0:front' : keys[0]);
  const s = has[face];
  const images = kit.images || {};
  const tidy = () => {
    if (item.stickers && !Object.keys(item.stickers).length) delete item.stickers;
    kit.images = usedImages(kit.customPieces || [], kit.images || {}, kit.items);
  };
  const full = () => !has[face] && Object.keys(has).length >= MAX_ITEM_STICKERS;
  const put = (image, pic = null) => {
    const old = (item.stickers || {})[face];
    const stickers = { ...(item.stickers || {}), [face]: { image, fit: old?.fit || 'fill', zoom: old?.zoom ?? 1, x: old?.x ?? 0.5, y: old?.y ?? 0.5 } };
    // the pictures the kit keeps once this one is on (one it replaces may go)
    const pool = pic ? { ...(kit.images || {}), [image]: pic } : kit.images || {};
    const keep = usedImages(kit.customPieces || [], pool, kit.items.map((it) => (it === item ? { stickers } : it)));
    if (Object.keys(keep).length > MAX_IMAGES) { toast(`A kit can keep ${MAX_IMAGES} pictures. Take a sticker off another piece first.`); return; }
    item.stickers = stickers;
    kit.images = keep;
    restructured();
  };
  const input = h('input', {
    id: 'item-sticker-picture', type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'sr-only',
    onchange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        if (full()) { toast(`A piece can have ${MAX_ITEM_STICKERS} stickers. Take one off first.`); return; }
        const p = await readPicture(file);
        if (getKit() !== kit || kit.items[index] !== item) return; // undo or another kit came in while it loaded
        put(p.id, { src: p.src, w: p.w, h: p.h, name: p.name });
      } catch (err) { toast(err.message); }
    },
  });
  const n = Object.keys(has).length;
  const body = [
    h('label', { class: 'field' }, 'Face',
      h('select', { id: 'item-sticker-face', 'data-view': '', onchange: (e) => { picked.set(item, e.target.value); restructured(); } },
        faces.map((f) => h('option', { value: f.key, selected: f.key === face }, has[f.key] ? `${f.label} ●` : f.label)))),
    h('div', { class: 'builder-pics item-sticker-pics', role: 'group', 'aria-label': 'Pictures' },
      Object.entries(images).map(([id, im]) => h('button', {
        type: 'button', class: 'builder-pic', 'data-image': id, 'aria-pressed': String(s?.image === id), title: im.name || 'Picture',
        onclick: () => (full() ? toast(`A piece can have ${MAX_ITEM_STICKERS} stickers. Take one off first.`) : put(id)),
      }, h('img', { src: im.src, alt: im.name || 'Picture' }))),
      h('label', { class: 'builder-pic builder-pic-add', title: 'Add a picture' }, input, '+', h('span', { class: 'sr-only' }, 'Add a picture'))),
    s ? [
      h('div', { class: 'chips builder-chips', role: 'group', 'aria-label': 'How it fills the face' },
        STICKER_FITS.map((f) => h('button', {
          type: 'button', class: 'chip', 'data-fit': f, 'aria-pressed': String(s.fit === f),
          onclick: () => { item.stickers[face] = { ...s, fit: f }; restructured(); },
        }, FIT_NAMES[f]))),
      h('button', {
        type: 'button', class: 'mm-btn mm-btn--sm mm-btn--quiet', 'data-action': 'remove-item-sticker',
        onclick: () => { const { [face]: _, ...rest } = item.stickers; item.stickers = rest; tidy(); restructured(); },
      }, 'Take the sticker off'),
    ] : null,
    h('p', { class: 'hint' }, s ? 'It prints on the print sheet on Make, and the build steps say where it goes.' : 'Pick a face, then a picture to stick on it. Stickers go on the print sheet on Make.'),
  ];
  const el = section('Stickers', body, { open: n > 0, count: n || undefined });
  el.classList.add('item-stickers');
  return el;
}
