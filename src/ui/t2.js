// T2 UI: the book-nook shell panel in the sidebar.
//
// The app passes in its form helpers so the panel looks like the rest of the
// sidebar. Choosing a shell stores `kit.shell` and keeps `kit.room` in step
// with the shell's interior, so the floor plan and LED planner agree with it;
// switching the shell off puts the room's own size back.

import { SHELLS } from '../shells/index.js';
import { shellRoom, shellPower } from '../shells/kit.js';

import { DEFAULT_GAP, SHELL_GAP_RANGE } from '../kit.js';
import { refitContents, listNames } from '../shells/refit.js';

const SIZE = ['width', 'depth', 'height'];
const sizeOf = (room) => Object.fromEntries(SIZE.map((k) => [k, room[k]]));

// what the last refit moved and took out, until the app picks it up (takeShellRefit)
let refit = { moved: 0, removed: [] };
function noteRefit(res, why) {
  refit = { moved: refit.moved + res.moved, removed: [...refit.removed, ...res.removed], why: res.removed.length ? why : refit.why };
}

/**
 * What switching a shell on, resizing it or switching it off just did to the
 * room's contents, once: { moved, removed: [names], message } (message only
 * when something was taken out, for a toast that offers to undo it).
 */
export function takeShellRefit() {
  const out = refit;
  refit = { moved: 0, removed: [] };
  if (out.removed.length) {
    const list = listNames(out.removed);
    out.message = `${list[0].toUpperCase()}${list.slice(1)} ${out.removed.length > 1 ? "don't" : "doesn't"} fit ${out.why}, so ${out.removed.length > 1 ? 'they were' : 'it was'} taken out.`;
  }
  return out;
}

/**
 * Bring the room's furniture, openings and lights into the room they now
 * stand in (`to`), from the one they were laid out for (kit.shell.contentRoom,
 * else `from`), and remember it.
 */
function fitContents(kit, from, to, why) {
  const was = kit.shell?.contentRoom || from;
  noteRefit(refitContents(kit, was, to), why);
  kit.shell.contentsFitted = contentsSig(kit);
}

// The room's contents as the shell found them, so switching it off again
// without having changed them inside puts them back exactly (a refit there
// and back can't: it rounds, and takes out what didn't fit).
const contentsOf = (kit) => structuredClone({ items: kit.items, openings: kit.openings, leds: kit.lighting?.leds, power: kit.lighting?.power });
const contentsSig = (kit) => JSON.stringify({ items: kit.items, openings: kit.openings, leds: kit.lighting?.leds });

/** Copy the shell's effective room size into kit.room (no-op without a shell). */
export function syncShellRoom(kit) {
  let prep = null;
  try { prep = shellRoom(kit); } catch { return; } // the compiler reports bad sizes
  if (!prep) return;
  const before = sizeOf(kit.room);
  for (const k of ['width', 'depth', 'height', 'ceiling']) kit.room[k] = prep.room[k];
  // a furnishable shell's inside is the room: its contents move in with it
  // (a whole-scene shell sets them aside untouched, for when it goes off)
  if (prep.def.furnishable) {
    const to = sizeOf(kit.room);
    const from = kit.shell.contentRoom || before;
    if (SIZE.some((k) => Math.abs(from[k] - to[k]) > 1e-9)) fitContents(kit, before, to, `in the ${prep.def.label.toLowerCase().replace(/ \(.*\)$/, '')}`);
    kit.shell.contentRoom = to;
  }
  // a shell that wires its own LEDs keeps the power box on its back wall, so the Power fields show where it is
  if (prep.def.wiredLights && kit.lighting) {
    const before = kit.lighting.power || {};
    const next = shellPower(before, prep.room);
    // remember where the box was the first time the shell moves it, so switching the shell off puts it back
    if (!kit.shell.powerBefore && PLACE.some((k) => next[k] !== before[k])) kit.shell.powerBefore = Object.fromEntries(PLACE.filter((k) => k in before).map((k) => [k, before[k]]));
    // in place: the Power fields on screen hold this object, and a new one would leave them editing a stale copy
    if (kit.lighting.power) Object.assign(kit.lighting.power, next);
    else kit.lighting.power = next;
  }
}
const PLACE = ['wall', 'pos', 'elev'];

/** Does this kit's shell place and wire its own LEDs (#16)? */
export const shellWiresLights = (kit) => !!(kit?.shell && SHELLS[kit.shell.type]?.wiredLights);

export function setShellType(kit, type) {
  if (!type) {
    const before = kit.shell?.roomBefore;
    const laidOut = kit.shell?.contentRoom;
    if (before) Object.assign(kit.room, before);
    const power = kit.shell?.powerBefore;
    if (power && kit.lighting?.power) {
      for (const k of PLACE) delete kit.lighting.power[k];
      Object.assign(kit.lighting.power, power);
    }
    const saved = kit.shell?.contentsBefore;
    if (saved && kit.shell.contentsFitted === contentsSig(kit)) {
      if (saved.items) kit.items = saved.items;
      if (saved.openings) kit.openings = saved.openings;
      if (kit.lighting) {
        if (saved.leds) kit.lighting.leds = saved.leds;
        if (saved.power && kit.lighting.power) {
          for (const k of Object.keys(kit.lighting.power)) delete kit.lighting.power[k];
          Object.assign(kit.lighting.power, saved.power);
        }
      }
    } else if (laidOut) noteRefit(refitContents(kit, laidOut, sizeOf(kit.room)), 'back in the room');
    kit.shell = null;
    return;
  }
  if (kit.shell) {
    if (kit.shell.type === type) return;
    // each shell keeps its own settings, so switching to another shell and back loses nothing
    const { paramsBy = {}, ...rest } = kit.shell;
    const saved = { ...paramsBy, [kit.shell.type]: kit.shell.params || {} };
    const params = saved[type] || {};
    delete saved[type];
    kit.shell = { ...rest, type, params };
    if (Object.keys(saved).some((k) => Object.keys(saved[k]).length)) kit.shell.paramsBy = saved;
  } else {
    const { width, depth, height, ceiling } = kit.room;
    kit.shell = { type, gap: { ...DEFAULT_GAP }, clearance: 2, params: {}, roomBefore: { width, depth, height, ceiling }, contentRoom: { width, depth, height },
      contentsBefore: contentsOf(kit), contentsFitted: contentsSig(kit) };
  }
  syncShellRoom(kit);
}

/**
 * Which Room box fields the shell takes over: `size` (width, depth, height,
 * ceiling) whenever a shell is on; `overlays` (wallpaper, floor) when the
 * shell is the whole scene. `note` explains it in the Room box section.
 */
export function roomLocks(kit) {
  const def = kit?.shell && SHELLS[kit.shell.type];
  if (!def) return { size: false, overlays: false, note: null };
  const overlays = !def.furnishable;
  const note = overlays
    ? 'Sized by the shell — change the shelf gap. Wallpaper and floor covering are off while the shell is the whole scene.'
    : 'Sized by the shell — change the shelf gap.';
  return { size: true, overlays, note };
}

const ROOM_SIZE_FIELDS = ['Width', 'Depth', 'Height'];
const ROOM_OVERLAY_FIELDS = ['Wallpaper', 'Floor covering'];

/** Disable the Room box fields a shell owns (found by their labels) and add the note. */
export function applyRoomLocks(kit, sectionEl, h) {
  const locks = roomLocks(kit);
  if (!locks.note) return;
  const labelled = (names) => [...sectionEl.querySelectorAll('label')]
    .filter((l) => l.querySelector('input') && names.some((n) => l.textContent.trim().startsWith(n)));
  const lock = (labels, withPicker = false) => labels.forEach((l) => {
    const input = l.querySelector('input');
    input.disabled = true;
    // overlays are off under a whole-scene shell: show that, but leave the
    // room's own setting alone so it returns with the room
    if (withPicker) input.checked = false;
    // each overlay checkbox is followed by its material picker
    const picker = withPicker && l.nextElementSibling?.querySelector('select');
    if (picker) picker.disabled = true;
  });
  if (locks.size) lock(labelled(ROOM_SIZE_FIELDS));
  if (locks.overlays) lock(labelled(ROOM_OVERLAY_FIELDS), true);
  sectionEl.querySelector('.section-body')?.prepend(h('p', { class: 'hint', 'data-room-lock': '' }, locks.note));
}

const tag = (field, key, value) => {
  field.querySelector('input, select')?.setAttribute(key, value);
  return field;
};

/** The sidebar section. `ui` = { h, section, numberField, selectField, checkField, changed, restructured }. */
export function shellSection(kit, ui) {
  const { h, section, numberField, selectField, checkField, changed, restructured } = ui;
  const sh = kit.shell;
  const def = sh && SHELLS[sh.type];
  const edit = (fn) => (v) => { fn(v); syncShellRoom(kit); changed(); };
  const body = [
    tag(selectField('Shape', sh?.type || '', [['', 'None (plain room box)'], ...Object.entries(SHELLS).map(([k, d]) => [k, d.label])],
      (v) => { setShellType(kit, v); restructured(); }), 'data-shell', 'type'),
  ];
  if (def) {
    body.push(
      h('p', { class: 'hint' }, 'Measure the shelf gap it slides into. The shell is cut from the structure board and replaces the room box; its inside becomes the room.'),
      h('div', { class: 'grid3' },
        ...[['w', 'Gap width'], ['h', 'Gap height'], ['d', 'Gap depth']].map(([k, label]) => tag(
          numberField(label, sh.gap[k], edit((v) => { sh.gap[k] = v; }), { min: SHELL_GAP_RANGE[0], max: SHELL_GAP_RANGE[1], unit: 'mm' }), 'data-shell-gap', k))),
      numberField('Clearance', sh.clearance ?? 2, edit((v) => { sh.clearance = Math.max(0, v); }), { min: 0, max: 10, step: 0.5, unit: 'mm' }),
    );
    if (def.params.length) {
      body.push(h('div', { class: 'grid2' }, def.params.map((p) => {
        const value = sh.params?.[p.key] ?? def.defaults[p.key];
        const set = edit((v) => { sh.params = { ...sh.params, [p.key]: v }; });
        if (p.type === 'bool') return tag(checkField(p.label, value, set), 'data-shell-param', p.key);
        if (p.type === 'choice') return tag(selectField(p.label, value, p.options, set), 'data-shell-param', p.key);
        if (p.type === 'material') {
          const opts = kit.materials.filter((m) => m.kind !== 'fabric').map((m) => [m.id, m.name]);
          return tag(selectField(p.label, value, opts, set), 'data-shell-param', p.key);
        }
        return tag(numberField(p.label, value, (v) => set(p.type === 'int' ? Math.round(v) : v),
          { min: p.min, max: p.max, step: p.step ?? 1, unit: p.unit }), 'data-shell-param', p.key);
      })));
    }
    if (!def.furnishable) body.push(h('p', { class: 'hint' }, 'This shell is the whole scene: furniture, windows and room LEDs are set aside while it is on.'));
  }
  const el = section('Book nook shell', body);
  el.dataset.panel = 'shell';
  return el;
}

/**
 * Gable roof on or off. Off keeps a pitch that was changed (as a roof of type
 * 'none', which nothing builds), so ticking it again gives the same roof back.
 */
export function setGableRoof(room, on) {
  const pitch = room.roof?.pitch ?? 40;
  if (!on && room.ceiling === false) room.ceiling = true; // no roof: the flat ceiling is the room's top
  if (on) room.roof = { type: 'gable', pitch };
  else if (pitch !== 40) room.roof = { type: 'none', pitch };
  else delete room.roof;
  return room;
}

/**
 * Room box roof controls, appended to the Room section (not while a shell is
 * on: shells bring their own roof options). `ui` = { h, numberField, checkField, changed, restructured }.
 */
export function appendRoofControls(kit, sectionEl, ui) {
  if (kit.shell) return;
  const { h, numberField, checkField, changed, restructured } = ui;
  const roof = kit.room.roof?.type === 'gable' ? kit.room.roof : null;
  const row = h('div', { class: 'grid2' },
    tag(checkField('Gable roof', !!roof, (v) => { setGableRoof(kit.room, v); restructured(); }), 'data-room-roof', 'gable'),
    roof ? tag(numberField('Roof pitch', roof.pitch, (v) => { roof.pitch = Math.max(20, Math.min(60, v)); changed(); },
      { min: 20, max: 60, step: 5, unit: '°' }), 'data-room-roof', 'pitch') : h('span'));
  // the room always has a top: under a roof it can be left open up to the roof instead of a flat ceiling
  const board = kit.materials?.find((m) => m.id === kit.room.material)?.kind === 'board'; // card boxes have no roof, so keep their ceiling
  const ceiling = roof && board ? tag(checkField('Flat ceiling under the roof', kit.room.ceiling !== false, (v) => { kit.room.ceiling = v; changed(); }), 'data-room-roof', 'ceiling') : null;
  const body = sectionEl.querySelector('.section-body') || sectionEl;
  const hint = body.querySelector(':scope > p.hint:last-child');
  for (const el of [row, ceiling]) if (el) hint ? body.insertBefore(el, hint) : body.append(el);
}
