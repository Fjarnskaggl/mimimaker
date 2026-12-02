// The inspector (#sidebar): the panel for whatever is selected — the room,
// a piece, a window or door, a light — or the lighting circuit on the Light
// step. It edits the kit the app holds, through the context the app passes in.

import { h, frag } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import { numberField, selectField, checkField, section } from '../ui/fields.js';
import { toast } from '../ui/toast.js';
import { MIMI } from '../ui/art.js';
import { CATALOG, itemSize } from '../catalog.js';
import { LED_COLORS } from '../lighting.js';
import { TOOL_NAMES } from '../materials.js';
import { collisions, coveredOpenings, itemParams } from '../plan.js';
import { replaceInPlace, kitFull } from '../app/kitio.js';
import { shoppingFile } from '../lighting/shopping.js';
// T2 shells, T5 lighting, T6 textures, T7 remix credit
import { shellSection, applyRoomLocks, appendRoofControls, shellWiresLights } from '../ui/t2.js';
import { renderSupplyField, renderCircuitSummary, renderEffectFields, renderMountField, renderShoppingButton, renderCoverField, renderSwitchFields } from '../ui/t5.js';
import { texturePicker, hoverPiece } from '../ui/t6.js';
import { remixCredit } from '../ui/t7.js';
import { keepFocus } from '../ui/focus.js';
import { ROOM_PRESETS, SIZE_LIMITS, finishedSize, currentPreset, applyPreset, roomLimits } from '../roomsizes.js';
import { listNames } from '../shells/refit.js';
import { itemStickersSection } from '../ui/itemstickers.js';
import { TEXTURES, PATTERN_TEXTURES } from '../textures/index.js';

/**
 * ctx: getKit and getCompiled (the kit and its compiled parts on screen, read
 * each time, since undo and new kits replace them), view (the app's view
 * state), update / changed / restructured (recompile, then redraw the views or
 * also this inspector), select(sel), selectedEntity(), planAction(action),
 * openDrawer(), addOpening(kind) and download(name, data, type).
 */
export function createInspector({ getKit, getCompiled, view, update, changed, restructured, select, selectedEntity, planAction, openDrawer, addOpening, download, editPiece }) {
  const matOptions = (filter = () => true) => getKit().materials.filter(filter).map((m) => [m.id, m.name]);
  const titleCase = (s) => s[0].toUpperCase() + s.slice(1);
  const cm = (n) => Math.round(n);

  function inspHead(kind, title, meta, { back = false } = {}) {
    return h('div', { class: 'insp-head' },
      h('span', { class: 'insp-kind' }, kind),
      h('h2', { class: 'insp-title', tabindex: '-1' }, title), // focus lands here when the control it was on is gone
      meta ? h('span', { class: 'insp-meta' }, meta) : null,
      back ? h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--quiet', 'data-action': 'back', onclick: () => select(null) }, 'Done') : null);
  }
  const insSec = (title, ...body) => h('section', { class: 'insp-sec' }, title ? h('h3', {}, title) : null, ...body);
  function notice(tone, word, text) {
    return h('div', { class: `mm-notice mm-notice--${tone} insp-notice`, role: tone === 'danger' ? 'alert' : null },
      ic(tone === 'success' ? 'check' : tone === 'info' ? 'info' : 'alert'), h('div', {}, h('b', {}, word), ' ', text));
  }

  // a row of the pieces list points at its piece in 3D, under the pointer or
  // focused (the pointer wins); rows go away when the inspector re-renders
  // without firing pointerleave or blur, so a re-render clears both
  const listPoint = { over: null, focus: null };
  function pointAt(key, index) {
    listPoint[key] = index;
    hoverPiece(listPoint.over ?? listPoint.focus);
    markPlanPoint();
  }
  /** The same on the floor plan: the row's piece gets the plan's hover look. */
  function markPlanPoint() {
    const i = listPoint.over ?? listPoint.focus;
    for (const g of document.querySelectorAll('.plan-canvas .plan-item')) g.classList.toggle('over', Number(g.dataset.index) === i);
  }


  /** keepScroll: a refresh mid-drag stays where the person has scrolled to. */
  function renderInspector({ keepScroll = false } = {}) {
    const sb = document.querySelector('#sidebar');
    if (view.step === 'make' || view.step === 'build') { sb.replaceChildren(); return; }
    const scroll = sb.scrollTop;
    if (listPoint.over != null || listPoint.focus != null) { listPoint.over = listPoint.focus = null; hoverPiece(null); markPlanPoint(); } // its rows are about to go
    const e = selectedEntity();
    let content;
    if (view.step === 'light') content = e?.kind === 'led' ? ledInspector(e) : lightingInspector();
    else if (e?.kind === 'item') content = itemInspector(e);
    else if (e?.kind === 'opening') content = openingInspector(e);
    else if (e?.kind === 'led') content = ledInspector(e);
    else content = roomInspector();
    // a rebuild keeps keyboard focus on the same control (or the heading),
    // so it never falls to <body>, where the 3D view's shortcuts would take keys
    keepFocus(sb, () => sb.replaceChildren(...content.filter(Boolean)), () => sb.querySelector('.insp-title'));
    sb.scrollTop = e && !keepScroll ? 0 : scroll;
  }

  const OPENING_KINDS = [['window', 'Window'], ['arch', 'Arched window'], ['round', 'Round window'], ['door', 'Door'], ['archdoor', 'Arched door']];
  const WALL_OPTIONS = [['back', 'Back wall'], ['left', 'Left wall'], ['right', 'Right wall']];
  const isDoor = (o) => o.kind === 'door' || o.kind === 'archdoor';

  function roomInspector() {
    const r = getKit().room;
    const clashes = new Set([...collisions(getKit()).flat(), ...coveredOpenings(getKit()).map(([i]) => i)]);
    const items = getKit().items.map((item, i) => {
      const def = CATALOG[item.type];
      const mat = getKit().materials.find((m) => m.id === item.material);
      return h('button', { type: 'button', class: `insp-row${clashes.has(i) ? ' clash' : ''}`, 'data-select-item': i, onclick: () => select({ kind: 'item', index: i }),
        // point at the piece in the 3D view while the row is under the pointer or focused
        onpointerenter: () => pointAt('over', i), onpointerleave: () => pointAt('over', null), onfocus: () => pointAt('focus', i), onblur: () => pointAt('focus', null) },
        h('span', { class: 'sw', style: `background:${mat?.color || '#ccc'}` }),
        h('span', { class: 'grow' }, def?.label || item.type),
        clashes.has(i) ? h('span', { class: 'mm-chip mm-chip--danger' }, 'Overlaps') : h('span', { class: 'k2' }, def?.group || ''));
    });
    const openings = getKit().openings.map((o, i) => h('button', { type: 'button', class: 'insp-row', 'data-select-opening': i, onclick: () => select({ kind: 'opening', index: i }) },
      ic(isDoor(o) ? 'joint' : 'window'),
      h('span', { class: 'grow' }, OPENING_KINDS.find((k) => k[0] === o.kind)?.[1] || o.kind),
      h('span', { class: 'k2' }, `${o.wall} wall`)));
    return [
      inspHead('Room', 'The room', `${cm(r.width)} × ${cm(r.depth)} × ${cm(r.height)} cm · 1:${getKit().scale}`),
      remixCredit(getKit(), { h }), // T7 remix credit
      roomSection(),
      shellSection(getKit(), { h, section, numberField, selectField, checkField, changed, restructured }), // T2 shells
      // the change goes into the getKit() object itself, so the inspector's sections
      // (which hold on to it) keep editing the getKit() that is on screen
      texturePicker({ section, selectField, getKit: () => getKit(), setKit: (next) => { replaceInPlace(getKit(), next); update(); } }), // T6 textures
      section('Furniture & decor', [
        items.length ? h('div', { class: 'insp-list' }, items) : h('p', { class: 'hint' }, 'No pieces yet.'),
        h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: openDrawer }, ic('plus'), 'Add a piece')),
      ], { count: getKit().items.length }),
      section('Windows & doors', [
        openings.length ? h('div', { class: 'insp-list' }, openings) : h('p', { class: 'hint' }, 'No windows or doors yet.'),
        h('div', { class: 'add-row' },
          h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: () => addOpening('window') }, ic('plus'), 'Window'),
          h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: () => addOpening('door') }, ic('plus'), 'Door')),
      ], { count: getKit().openings.length, open: false }),
    ];
  }

  function roomSection() {
    const r = getKit().room;
    const lim = roomLimits(getKit()); // resizable within reason: a finished box SIZE_LIMITS mm each way
    const sizing = getKit().shell ? null : roomSizeFields();
    const resized = () => { changed(); sizing?.refresh(); };
    const el = section('Room box', [
      sizing,
      h('div', { class: 'grid3' },
        numberField('Width', r.width, (v) => { r.width = v; resized(); }, { min: lim.width[0], max: lim.width[1], unit: 'cm' }),
        numberField('Depth', r.depth, (v) => { r.depth = v; resized(); }, { min: lim.depth[0], max: lim.depth[1], unit: 'cm' }),
        numberField('Height', r.height, (v) => { r.height = v; resized(); }, { min: lim.height[0], max: lim.height[1], unit: 'cm' }),
      ),
      selectField('Structure board', r.material, matOptions((m) => m.kind !== 'fabric'), (v) => { r.material = v; changed(); }),
      h('div', { class: 'grid2' },
        checkField('Wallpaper', r.wallpaper.enabled, (v) => { r.wallpaper.enabled = v; changed(); }),
        selectField('', r.wallpaper.material, matOptions((m) => m.kind === 'card'), (v) => { r.wallpaper.material = v; changed(); }, { ariaLabel: 'Wallpaper material' }),
        checkField('Floor covering', r.floor.enabled, (v) => { r.floor.enabled = v; changed(); }),
        selectField('', r.floor.material, matOptions((m) => m.kind !== 'board' || m.thickness <= 1), (v) => { r.floor.material = v; changed(); }, { ariaLabel: 'Floor covering material' }),
      ),
      selectField('Window and door trim', r.trimMaterial, matOptions((m) => m.kind !== 'fabric'), (v) => { r.trimMaterial = v; changed(); }),
      h('p', { class: 'hint' }, 'Real-world sizes; the scale shrinks them to the model.'),
    ]);
    applyRoomLocks(getKit(), el, h); // T2 shells: the shell owns the room size (and overlays for whole-scene shells)
    appendRoofControls(getKit(), el, { h, numberField, checkField, changed, restructured }); // T2 roofs
    return el;
  }

  /** Standard kit sizes to pick from, and the finished size of the box as it is now. */
  function roomSizeFields() {
    const cm = (mm) => (Math.round(mm) / 10).toLocaleString('en', { maximumFractionDigits: 1 });
    const options = [...ROOM_PRESETS.map((p) => [p.id, `${p.name} · ${cm(p.w)} × ${cm(p.d)} × ${cm(p.h)} cm`]), ['', 'Custom size']];
    const pick = selectField('Size', '', options, (id) => {
      if (!id) { refresh(); return; } // "Custom size" is what the fields below make
      const { removed } = applyPreset(getKit(), id);
      if (removed.length) toast(`Took out ${listNames(removed)}: no room for it in the smaller box.`);
      restructured();
    });
    const select = pick.querySelector('select');
    select.setAttribute('data-room-size', '');
    select.setAttribute('data-lossy', ''); // a smaller box takes out what no longer fits: only Undo brings it back
    const note = h('p', { class: 'hint', 'data-room-finished': '' });
    const lim = SIZE_LIMITS;
    // the picker and the finished size follow the Width, Depth and Height fields as they're typed
    function refresh() {
      const now = finishedSize(getKit()), preset = currentPreset(getKit());
      select.value = preset?.id || '';
      note.textContent = `Finished box: ${cm(now.w)} × ${cm(now.d)} × ${cm(now.h)} cm (width × depth × height)${preset ? `, the size of ${preset.like}` : ''}. Resize it from ${cm(lim.w[0])} to ${cm(lim.w[1])} cm wide, ${cm(lim.d[0])} to ${cm(lim.d[1])} cm deep and ${cm(lim.h[0])} to ${cm(lim.h[1])} cm tall.`;
    }
    refresh();
    return Object.assign(h('div', { class: 'room-size' }, pick, note), { refresh });
  }

  function materialHint(id) {
    const m = getKit().materials.find((x) => x.id === id);
    return m ? `${TOOL_NAMES[m.tool] || m.tool} · ${m.thickness} mm` : '';
  }

  /** What's wrong with where piece i sits: it overlaps another piece, or hangs over a window or door. */
  function itemNotices(i, def) {
    const clash = collisions(getKit()).some((pair) => pair.includes(i));
    const covers = coveredOpenings(getKit()).find(([k]) => k === i);
    const kind = covers && getKit().openings[covers[1]]?.kind;
    const onWall = def.placement === 'wall';
    return [
      clash ? notice('danger', 'Overlaps another piece.', onWall ? 'Move one of them along the wall or up or down it.' : 'Move one of them on the floor plan.') : null,
      covers ? notice('danger', `Hangs over a ${kind === 'door' || kind === 'archdoor' ? 'door' : 'window'}.`, 'Move it along the wall or onto another wall.') : null,
    ].filter(Boolean);
  }

  function itemInspector(e) {
    const { obj: item, def, index: i } = e;
    const at = view.dragging?.item === item ? { ...item, ...view.dragging.changes } : item; // where a 3D handle drag has it right now
    if (!def) return [inspHead('Piece', `Unknown piece (${item.type})`, '', { back: true })];
    item.params ||= {};
    const [w, d, hgt] = itemSize(item.type, itemParams(item));
    const nums = def.params.filter((p) => p.type !== 'select');
    const params = def.params.map((p) => {
      const val = item.params[p.key] ?? def.defaults[p.key];
      if (p.type === 'select') return selectField(p.label, val, p.options.map((o) => [o, titleCase(o)]), (v) => { item.params[p.key] = v; changed(); });
      return numberField(p.label, val, (v) => { item.params[p.key] = v; changed(); }, { min: p.min, max: p.max, step: p.step, unit: p.unit });
    });
    const placement = def.placement === 'wall'
      ? [selectField('Wall', item.wall || 'back', WALL_OPTIONS, (v) => { item.wall = v; changed(); }),
        numberField('Along wall', at.pos ?? 0, (v) => { item.pos = v; changed(); }, { min: 0, unit: 'cm' }),
        numberField('Centre height', at.elev ?? 0, (v) => { item.elev = v; changed(); }, { min: 0, unit: 'cm' })]
      : [numberField('From left', at.x ?? 0, (v) => { item.x = v; changed(); }, { min: 0, unit: 'cm' }),
        numberField('From back', at.y ?? 0, (v) => { item.y = v; changed(); }, { min: 0, unit: 'cm' }),
        selectField('Turn', at.rot || 0, [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']], (v) => { item.rot = Number(v); changed(); })];
    const matFilter = def.mat === 'fabric' ? () => true : (m) => m.kind !== 'fabric';
    return [
      inspHead('Piece', def.label, `${cm(w)} × ${cm(d)} × ${cm(hgt)} cm · ${def.group}`, { back: true }),
      // refreshed in place on every edit (refreshCircuit), so moving a piece clears or shows them at once
      h('div', { class: 'insp-notices', 'data-item-notices': i }, ...itemNotices(i, def)),
      insSec('Size and shape', h('div', { class: nums.length >= 3 ? 'grid3' : 'grid2' }, params)),
      insSec('Material',
        h('label', { class: 'field' }, h('select', { 'aria-label': 'Material', onchange: (ev) => { item.material = ev.target.value; restructured(); } },
          matOptions(matFilter).map(([v, t]) => h('option', { value: v, selected: v === item.material }, t)))),
        h('p', { class: 'hint' }, materialHint(item.material)),
        // card pieces can come printed in a pattern, on the print sheet (kit printouts)
        (getKit().materials.find((m) => m.id === item.material) ?? getKit().materials[0])?.kind === 'card' // as compileKit reads it
          ? selectField('Printed pattern', item.pattern || '', [['', 'None (plain card)'], ...PATTERN_TEXTURES.map((id) => [id, TEXTURES.find((t) => t.id === id).name])], (v) => { if (v) item.pattern = v; else delete item.pattern; restructured(); })
          : null),
      def.custom ? null : itemStickersSection({ getKit, item, index: i, compiled: getCompiled(), restructured, toast }), // a custom piece's stickers are edited in the builder
      section('Position', [h('div', { class: 'grid3' }, placement), h('p', { class: 'hint' }, 'Or drag it on the floor plan.')], { open: false }),
      h('div', { class: 'insp-actions' },
        def.custom && editPiece ? h('button', { type: 'button', class: 'mm-btn mm-btn--sm', 'data-action': 'edit-piece', onclick: () => editPiece(item.type, i) }, 'Edit in builder') : null,
        h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: () => planAction('duplicate') }, 'Duplicate'),
        def.placement === 'floor' ? h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: () => planAction('rotate') }, 'Rotate') : null,
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--danger', onclick: () => planAction('delete') }, 'Remove')),
    ];
  }

  function openingInspector(e) {
    const o = e.obj;
    const label = OPENING_KINDS.find((k) => k[0] === o.kind)?.[1] || 'Opening';
    return [
      inspHead(isDoor(o) ? 'Door' : 'Window', label, `${o.wall} wall · ${cm(o.width)} × ${cm(o.height)} cm`, { back: true }),
      insSec('Size and shape',
        h('div', { class: 'grid2' },
          selectField('Type', o.kind, OPENING_KINDS, (v) => { o.kind = v; restructured(); }),
          isDoor(o) ? h('span') : numberField('Sill height', o.sill, (v) => { o.sill = v; changed(); }, { min: 0, unit: 'cm' }),
          numberField('Width', o.width, (v) => { o.width = v; changed(); }, { min: 5, max: 1000, unit: 'cm' }),
          numberField('Height', o.height, (v) => { o.height = v; changed(); }, { min: 5, max: 1000, unit: 'cm' })),
        checkField('Add a trim frame', o.trim, (v) => { o.trim = v; changed(); })),
      insSec('Where',
        h('div', { class: 'grid2' },
          selectField('Wall', o.wall, WALL_OPTIONS, (v) => { o.wall = v; restructured(); }),
          numberField(o.wall === 'back' ? 'From left' : 'From front', o.pos, (v) => { o.pos = v; changed(); }, { min: 0, unit: 'cm' })),
        h('p', { class: 'hint' }, 'Measured to the centre. Or slide it along its wall on the floor plan.')),
      h('div', { class: 'insp-actions' }, h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--danger', onclick: () => planAction('delete') }, 'Remove')),
    ];
  }

  function ledInspector(e) {
    const led = e.obj;
    const place = led.mount === 'wall'
      ? [selectField('Wall', led.wall || 'back', WALL_OPTIONS, (v) => { led.wall = v; changed(); }),
        numberField('Along wall', led.pos ?? 0, (v) => { led.pos = v; changed(); }, { min: 0, unit: 'cm' }),
        numberField('Height', led.elev ?? 0, (v) => { led.elev = v; changed(); }, { min: 0, unit: 'cm' })]
      : [numberField('From left', led.x ?? 0, (v) => { led.x = v; changed(); }, { min: 0, unit: 'cm' }),
        numberField('From back', led.y ?? 0, (v) => { led.y = v; changed(); }, { min: 0, unit: 'cm' }),
        // a floor light can stand up in a lamp: its wires still come up through the floor
        ...(led.mount === 'floor' ? [numberField('Bulb height', led.height ?? 0, (v) => { led.height = v; changed(); }, { min: 0, unit: 'cm' })] : [])];
    const colour = LED_COLORS[led.color] || LED_COLORS.warm;
    return [
      inspHead('Light', `L${e.index + 1}${led.name ? ` · ${led.name}` : ''}`, `${led.mount} · ${colour.name}`, { back: true }),
      insSec('Light',
        h('label', { class: 'field' }, 'Name', h('input', { value: led.name || '', oninput: (ev) => { led.name = ev.target.value; changed(); } })),
        h('div', { class: 'grid2' },
          selectField('Mounted on', led.mount, [['wall', 'Wall'], ['ceiling', 'Ceiling'], ['floor', 'Floor or a lamp']], (v) => { led.mount = v; restructured(); }),
          selectField('Colour', led.color || 'warm', Object.entries(LED_COLORS).map(([k, c]) => [k, c.name]), (v) => { led.color = v; restructured(); })),
        renderEffectFields(led, { selectField, numberField, changed, restructured })), // [T5] effect picker
      insSec('Where', h('div', { class: led.mount === 'ceiling' ? 'grid2' : 'grid3' }, place),
        led.mount === 'floor' ? h('p', { class: 'hint' }, 'Bulb height lifts the light into a lamp\'s shade or onto a table; the wires still come up through the floor at its foot.') : null,
        checkField(led.mount === 'floor' ? 'Card lampshade round the bulb' : 'Card shade round the bulb', !!led.shade, (v) => { led.shade = v; restructured(); })),
      h('div', { class: 'insp-actions' }, h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--danger', onclick: () => planAction('delete') }, 'Remove')),
    ];
  }

  function addLed(mount, { selectIt = true } = {}) {
    const full = kitFull(getKit(), 'light'); // undo, redo and a reload keep at most this many
    if (full) { toast(full); return; }
    const L = getKit().lighting;
    L.enabled = true;
    const led = { name: '', mount, color: 'warm' };
    if (mount === 'wall') Object.assign(led, { wall: 'back', pos: Math.round(getKit().room.width / 2), elev: 180, shade: true }); // a sconce, not a bare glow
    else Object.assign(led, { x: Math.round(getKit().room.width / 2), y: Math.round(getKit().room.depth / 2) });
    if (mount === 'ceiling' && !getKit().room.ceiling) { getKit().room.ceiling = true; toast('Turned on the ceiling for the ceiling light.'); }
    L.leds.push(led);
    if (selectIt) view.sel = { kind: 'led', index: L.leds.length - 1 };
    restructured();
  }

  function lightingInspector() {
    const L = getKit().lighting;
    // >>> T2 shells: a shell that places its own LEDs (#16) lists them instead of the room's
    if (shellWiresLights(getKit())) {
      const shellLeds = (getCompiled()?.lighting?.leds || []).filter((l) => l.inside);
      const powerFields = lightingInspectorPower(L);
      const on = L.enabled && getCompiled()?.lighting?.enabled;
      return [
        inspHead('Lighting', 'Circuit', `${shellLeds.length} light${shellLeds.length === 1 ? '' : 's'}`),
        on ? renderCircuitSummary(getCompiled().lighting.circuit) : !L.enabled ? lightsOffNotice('to wire the shell\'s LEDs') : null,
        section('Lights', [
          h('p', { class: 'hint', 'data-shell-lights': '' }, 'The shell places these LEDs itself (behind an alley\'s lit windows, under shelves, floors and roofs). Change the shell in its panel to move them.'),
          h('div', { class: 'insp-list' }, shellLeds.map((led) => h('div', { class: 'insp-row' },
            h('span', { class: 'led-dot', style: `background:${LED_COLORS[led.color]?.hex || LED_COLORS.warm.hex}` }),
            h('span', { class: 'grow' }, `${led.label}${led.name ? ` · ${led.name}` : ''}`),
            h('span', { class: 'k2' }, led.where)))),
        ], { count: shellLeds.length }),
        section('Power', powerFields, { open: false }),
      ];
    }
    // <<< T2 shells
    if (!L.leds.length) {
      return [
        inspHead('Lighting', 'Lights', ''),
        h('div', { class: 'mm-empty' }, frag(MIMI.sleep),
          h('h3', {}, 'No lights yet'),
          h('p', {}, 'Add a light and Mimi will plan the wiring, the battery and the lead lengths.'),
          h('button', { type: 'button', class: 'mm-btn mm-btn--primary', onclick: () => addLed('wall', { selectIt: false }) }, ic('plus'), 'Add a wall light')),
      ];
    }
    const rows = L.leds.map((led, i) => h('button', { type: 'button', class: 'insp-row', 'data-select-led': i, onclick: () => select({ kind: 'led', index: i }) },
      h('span', { class: 'led-dot', style: `background:${LED_COLORS[led.color]?.hex || LED_COLORS.warm.hex}` }),
      h('span', { class: 'grow' }, `L${i + 1}${led.name ? ` · ${led.name}` : ''}`),
      h('span', { class: 'k2' }, led.mount)));
    const on = L.enabled && getCompiled()?.lighting?.enabled;
    return [
      inspHead('Lighting', 'Circuit', `${L.leds.length} light${L.leds.length === 1 ? '' : 's'}`),
      on ? renderCircuitSummary(getCompiled().lighting.circuit) : !L.enabled ? lightsOffNotice('to cut the wire holes') : null, // [T5] circuit summary
      section('Lights', [
        h('div', { class: 'insp-list' }, rows),
        h('div', { class: 'add-row' },
          h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: () => addLed('wall') }, ic('plus'), 'Wall'),
          h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: () => addLed('ceiling') }, ic('plus'), 'Ceiling'),
          h('button', { type: 'button', class: 'mm-btn mm-btn--sm', onclick: () => addLed('floor') }, ic('plus'), 'Floor')),
      ], { count: L.leds.length }),
      section('Power', lightingInspectorPower(L), { open: false }),
    ];
  }

  /** "Lights are off" with a button that turns them on (the Power section starts closed). */
  function lightsOffNotice(why) {
    const n = notice('info', 'Lights are off.', `Turn them on ${why}.`);
    n.querySelector('div').append(' ', h('button', { type: 'button', class: 'mm-btn mm-btn--sm', 'data-action': 'lights-on', onclick: turnLightsOn }, 'Turn lights on'));
    return n;
  }
  function turnLightsOn() { getKit().lighting.enabled = true; restructured(); }

  /** Which wall the power box is on; a shell that wires its own LEDs keeps it on its back wall. */
  function powerWallField(L) {
    const field = selectField('Power box', L.power.wall, WALL_OPTIONS, (v) => { L.power.wall = v; changed(); });
    if (shellWiresLights(getKit())) {
      const sel = field.querySelector('select');
      sel.disabled = true;
      sel.title = 'The shell wires its LEDs through its back wall, so the power box stays there.';
    }
    return field;
  }

  function lightingInspectorPower(L) {
    return [
      checkField('Lights on (cut the wire holes)', L.enabled, (v) => { L.enabled = v; restructured(); }),
      h('div', { class: 'grid2' },
        renderSupplyField(L.power, changed), // [T5] supply picker
        numberField('Wire hole', L.holeDiameter, (v) => { L.holeDiameter = Math.max(1, v); changed(); }, { min: 1, max: 8, step: 0.5, unit: 'mm' })),
      renderMountField(L.power, restructured), // [T5] mount picker (restructured: the base adds switch fields)
      renderSwitchFields(L.power, changed), // [T5] hidden base switch
      renderCoverField(L, { checkField, restructured, toast, range: () => getCompiled()?.lighting?.coverRange }), // read on change: the supply may have changed since // [T5] cable cover
      renderShoppingButton(() => { const f = shoppingFile(getCompiled().lighting); if (f) download(f.name, f.data, f.type); }), // [T5] shopping list
      // a hidden base sits on the floor, so its height does nothing there
      h('div', { class: L.power.mount === 'base' ? 'grid2' : 'grid3' },
        powerWallField(L),
        numberField('Along wall', L.power.pos, (v) => { L.power.pos = v; changed(); }, { min: 0, unit: 'cm' }),
        L.power.mount === 'base' ? null : numberField('Height', L.power.elev, (v) => { L.power.elev = v; changed(); }, { min: 0, unit: 'cm' })),
    ];
  }

  /** Keep the circuit card live while fields in the Light inspector change. */
  function refreshCircuit() {
    const card = document.querySelector('#sidebar .t5-circuit');
    if (card && getCompiled().lighting?.enabled) card.replaceWith(renderCircuitSummary(getCompiled().lighting.circuit)); // [T5]
    const notes = document.querySelector('#sidebar [data-item-notices]');
    const i = Number(notes?.dataset.itemNotices), item = getKit().items[i];
    if (notes && item && CATALOG[item.type]) notes.replaceChildren(...itemNotices(i, CATALOG[item.type]));
  }

  return { renderInspector, refreshCircuit, markPlanPoint, turnLightsOn };
}
