// The Start dialog: begin from a room type or a blank room, or open a file.
// Starting a room replaces the kit and leaves the old one one Undo away.

import { newKitId } from '../app/kitio.js';
import { ROOM_TYPES, applyRoomType } from '../templates.js';
import { MIMI, icon } from '../ui/art.js';
import { frag, h } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import { resetZoom } from '../ui/t6.js';

const $ = (sel) => document.querySelector(sel);

/**
 * ctx: getKit / setKit (the kit on screen), view, undoToast(msg),
 * restructured(), closeDrawer(), closePops(), thumbCache (piece thumbnails,
 * cleared for a new room) and roomThumb(id) (a room type's picture).
 */
export function createStart({ getKit, setKit, view, undoToast, restructured, closeDrawer, closePops, thumbCache, roomThumb }) {
  // T7: a room started from Start is not a remix, so it drops the remix credit.
  function freshRoom(next) { delete next.origin; return next; }
  function replaceKit(next, message, { keepId = false } = {}) {
    if (!keepId) {
      next.id = newKitId(); // a new room starts its own build progress
      delete next.progressName;
    }
    setKit(next);
    resetZoom(); // T6: a new room starts in its fitted view
    $('#kit-name').value = getKit().name;
    view.sel = null;
    thumbCache.clear();
    closeDrawer();
    if ($('#start').open) $('#start').close();
    restructured();
    undoToast(message);
  }

  function buildStart() {
    const dlg = $('#start');
    const cards = ROOM_TYPES.map((rt) => h('button', {
      class: 'rt-card', type: 'button', 'aria-label': `Start from ${rt.name}`, 'data-room': rt.id,
      onclick: () => replaceKit(freshRoom(applyRoomType(getKit(), rt.id)), `${rt.name} loaded. Click any piece to change it.`),
    }, h('span', { class: 'thumb' }), h('strong', {}, rt.name), h('span', { class: 'rt-blurb' }, rt.blurb)));
    const blank = h('button', {
      id: 'start-blank', class: 'rt-card blank', type: 'button',
      onclick: () => {
        const next = structuredClone(getKit());
        Object.assign(next, { name: 'My room', items: [], openings: [], shell: null });
        delete next.roomType;
        next.lighting = { ...next.lighting, enabled: false, leds: [] };
        replaceKit(freshRoom(next), 'Blank room ready. Add pieces from the Pieces drawer.');
      },
    }, h('span', { class: 'thumb' }, ic('plus')), h('strong', {}, 'Blank room'), h('span', { class: 'rt-blurb' }, 'An empty box at the current size. Add your own pieces.'));
    dlg.replaceChildren(h('div', { class: 'start-inner' },
      h('div', { class: 'start-head' }, frag(MIMI.hello),
        h('div', {}, h('h2', {}, 'Make a tiny world'),
          h('p', {}, 'Pick a room to start from. It replaces the room, its furniture and lights; your scale, machine and materials stay.')),
        h('button', { type: 'button', class: 'mm-btn mm-btn--quiet mm-btn--icon', 'data-action': 'close', 'aria-label': 'Close', onclick: () => dlg.close() }, ic('close'))),
      h('div', { class: 'rt-grid' }, cards, blank),
      h('div', { class: 'start-foot' },
        h('label', { class: 'mm-btn', for: 'file-open' }, ic('sheets'), 'Open a file'),
        h('button', { type: 'button', class: 'mm-btn mm-btn--quiet', onclick: () => dlg.close() }, 'Keep my design'))));
  }
  function openStart() {
    closePops();
    const dlg = $('#start');
    for (const card of dlg.querySelectorAll('.rt-card[data-room]')) {
      const thumb = card.querySelector('.thumb');
      if (!thumb.firstChild) thumb.innerHTML = roomThumb(card.dataset.room);
    }
    dlg.showModal();
  }

  return { replaceKit, buildStart, openStart };
}
