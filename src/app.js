// UI controller: edits the kit object, recompiles, and renders the views.
//
// Layout (the mimimaker design system): four steps — Design · Light · Make ·
// Build — each owning the workspace; a contextual inspector (#sidebar) that
// shows only the selected thing; a Checks pill instead of warning banners;
// the piece library in a drawer; room types in a Start dialog.

import { compileKit, kitFull } from './kit.js';
import { CATALOG, defaultKit, defaultMaterialFor, syncCustomPieces } from './catalog.js';
import { imageIdFor, usedImages, withoutImages } from './pieces/custom.js';
import { createBuilderWiring } from './app/builder.js';
import { applyRoomType } from './templates.js';
import { rotateItem, snap, placeNewItem, addWindow } from './plan.js';
import { estimateCutMinutes, formatMinutes } from './make.js';
import { unwrapKitFile } from './share.js';
import { renderScene } from './preview3d.js';
import { makeZip } from './zip.js';
import { icon, MARK } from './ui/art.js';
import { checksSummary } from './ui/checks.js';
// T6: WebGL viewer + SVG fallback
import { drawStage, rendererToggle, attachPicking, stageProjector, previewItem, onStageDrawn } from './ui/t6.js';
import { drawGizmo } from './ui/gizmo.js';
// T1: piece library (search, difficulty, part counts)
import { pieceLibrary } from './ui/t1.js';
// T3 wiring: per-machine cut files
import { nestInBackground } from './ui/t3.js';
// T2 shells
import { syncShellRoom, shellWiresLights, takeShellRefit } from './ui/t2.js';
import { openSubmitDialog, openBundleDialog } from './ui/t7.js';
import { creatorBundle } from './share/bundle.js';
import { h } from './ui/dom.js';
import { ic } from './ui/icons.js';
import { createInspector } from './views/inspector.js';
import { createPlanEditor } from './views/plan.js';
import { download, slug } from './app/files.js';
import { renderWiring } from './views/wiring.js';
import { renderBuild } from './views/build.js';
import { createMakeView } from './views/make.js';
import { createStart } from './views/start.js';
import { createSharing } from './app/share.js';
import { toast } from './ui/toast.js';
import { normalizeKit, loadKit, saveKit, NOT_A_KIT } from './app/kitio.js';
import { createHistory } from './app/history.js';
import { keepFocus } from './ui/focus.js';

const $ = (sel) => document.querySelector(sel);

let kit = loadKit();
const hadStoredKit = !!kit; // a design of the person's own was saved here before this visit
kit ||= normalizeKit(defaultKit());
let compiled = null;
// step: design | light | make | build. views: what the stage shows per step.
// tab mirrors the old tab names for thread modules (T3 re-renders on 'sheets').
const view = {
  step: 'design', views: { design: '3d', light: '3d' }, tab: 'preview',
  yaw: -32, pitch: 26, theme: 'Basics', night: false, sel: null, snap: 5,
};
const stats = { compiles: 0 }; // work counters for the perf budgets (test/e2e/perf-*.e2e.cjs)

// ------------------------------------------------------------- recompile
function update({ sidebar = false } = {}) {
  syncCustomPieces(kit.customPieces || []); // this kit's own pieces in the catalogue (cached: cheap when nothing changed)
  syncShellRoom(kit); // T2 shells: the room follows the shell after any edit (scale, board thickness, undo)
  if (kit.images) kit.images = usedImages(kit.customPieces || [], kit.images, kit.items); // a piece taken out takes its pictures
  try {
    stats.compiles++;
    compiled = compileKit(kit);
  } catch (err) {
    console.error(err);
    compiled = null;
    showBuildError(err);
    return;
  }
  // pictures are big: when the kit won't fit, keep it without them, and say so once
  if (!saveKit(kit) && Object.keys(kit.images || {}).length && saveKit(withoutImages(kit)) && !storageWarned) {
    storageWarned = true;
    toast('This browser has no room for your pictures: it keeps the kit without them. Use File → Save as a file to keep them.');
  }
  if (sidebar) {
    if (view.step === 'make') $('#view').dataset.key = ''; // rebuild Make's controls too
    renderInspector();
  } else refreshCircuit();
  renderSummary();
  renderChecks();
  if (sidebar && view.step === 'make') keepFocus($('#view'), renderView, () => $('#view .page-head h2')); // Make's controls were rebuilt
  else renderView();
  nestInBackground(compiled, (c) => { if (c !== compiled) return; renderSummary(); if (view.tab === 'sheets' || view.tab === 'guide') renderView(); }); // T3
  if (!hist.restoring) (sidebar ? hist.commitNow() : hist.scheduleCommit());
  // T2 shells: pieces a shell had no room for were taken out; say which, with an Undo
  const refit = takeShellRefit();
  if (refit.message && !hist.restoring) hist.undoToast(refit.message);
}

// ---------------------------------------------------------------- history
// recording, undo, redo and undo toasts live in app/history.js; putting a
// recorded state back on screen is the app's part. Steps leave out the pictures
// (each can be a megabyte): kept once here, a step put back takes the ones it uses.
let storageWarned = false, imagePool = {};
const hist = createHistory({
  getKit: () => kit, apply: applyState, onChange: updateUndoButtons, toast,
  serialize: (k) => { Object.assign(imagePool, k.images || {}); return JSON.stringify(withoutImages(k)); },
});
function applyState(state) {
  const before = kit;
  const next = JSON.parse(state);
  if (next.customPieces?.length || next.items?.some((it) => it.stickers)) next.images = usedImages(next.customPieces || [], imagePool, next.items);
  kit = normalizeKit(next);
  if ($('#builder')) closeDrawer(); // the builder was editing the kit undo just replaced
  $('#kit-name').value = kit.name;
  view.dragging = null;
  // keep the selection when undo/redo only moved or changed it (so the handles
  // stay for another try); drop it when pieces came or went, as indexes shift
  if (!sameThing(before, kit, view.sel)) view.sel = null;
  update({ sidebar: true });
}
function sameThing(a, b, sel) {
  if (!sel) return false;
  const list = (k) => (sel.kind === 'item' ? k.items : sel.kind === 'opening' ? k.openings : k.lighting?.leds) || [];
  const A = list(a), B = list(b);
  return A.length === B.length && B[sel.index] != null && (sel.kind !== 'item' || A[sel.index]?.type === B[sel.index].type);
}
const undo = () => hist.undo();
const redo = () => hist.redo();
function updateUndoButtons() {
  const u = document.getElementById('btn-undo'), r = document.getElementById('btn-redo');
  if (u) u.disabled = !hist.canUndo;
  if (r) r.disabled = !hist.canRedo;
}
const changed = () => update();
const restructured = () => update({ sidebar: true });

// ------------------------------------------------------------------- steps
const TABS = { design: { '3d': 'preview', plan: 'plan' }, light: { '3d': 'preview', plan: 'plan', wiring: 'ledmap' }, make: 'sheets', build: 'guide' };
function syncTab() {
  const t = TABS[view.step];
  view.tab = typeof t === 'string' ? t : t[view.views[view.step]];
}
function setStep(step) {
  if (step === view.step) return;
  view.step = step;
  syncTab();
  $('#workspace').dataset.step = step;
  document.querySelectorAll('.mm-steps [data-step]').forEach((b) => (b.dataset.step === step ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current')));
  if (step !== 'design') closeDrawer();
  if (step !== 'design' && view.sel?.kind !== 'led') view.sel = null; // pieces and openings are edited on Design
  $('#view').dataset.key = '';
  $('#view').replaceChildren();
  $('#view').scrollTop = 0;
  renderInspector();
  renderView();
}
function setStageView(name) {
  view.views[view.step] = name;
  syncTab();
  renderView();
}

// --------------------------------------------------------------- inspector
function select(sel) {
  view.sel = sel;
  renderInspector();
  // the stage on screen shows the selection too, right away (the 3D view
  // renders on demand, so nothing else would redraw it until the next orbit)
  if (view.tab === 'plan') drawPlan();
  else if (view.tab === 'preview') drawScene();
}

// the floor plan editor and the shortcuts (views/plan.js). It and the
// inspector use each other, so it reaches the inspector's functions when it
// calls them, by which time the inspector exists
const { selectedEntity, drawPlan, planAction, buildPlan, onKey } = createPlanEditor({
  getKit: () => kit, view, select,
  renderInspector: (opts) => renderInspector(opts), markPlanPoint: () => markPlanPoint(),
  changed, restructured, undoToast: (msg) => hist.undoToast(msg), toast, undo, redo, closePops: () => closePops({ refocus: true }), closeDrawer,
});

const { renderInspector, refreshCircuit, markPlanPoint, turnLightsOn } = createInspector({
  getKit: () => kit, getCompiled: () => compiled, view, update, changed, restructured,
  select, selectedEntity, planAction, openDrawer, addOpening, download,
  editPiece: (id, itemIndex) => { const piece = kit.customPieces?.find((c) => c.id === id); if (piece) openBuilder({ piece, itemIndex }); },
});

// ------------------------------------------------------------ piece drawer
const thumbCache = new Map();
function itemThumb(type) {
  const def = CATALOG[type];
  const material = defaultMaterialFor(def, kit.materials);
  const key = `${type}|${kit.materials.find((m) => m.id === material)?.color}${def.custom ? `|${imageIdFor(JSON.stringify(def.custom))}` : ''}`; // a piece of your own: its version too (undo can bring back an older one)
  if (thumbCache.has(key)) return thumbCache.get(key);
  let svg = '';
  try {
    const big = { ...kit.room, width: 1500, depth: 1500, height: 1500, ceiling: false, wallpaper: { enabled: false, material: 'paper' }, floor: { enabled: false, material: 'card65' } };
    const c = compileKit({ ...kit, shell: null, room: big, openings: [], lighting: { enabled: false }, items: [{ type, params: { ...def.defaults }, material, x: 0, y: 0, rot: 0, wall: 'back', pos: 750, elev: 400 }] });
    svg = renderScene(c.faces3d.filter((f) => f.item === 0), { yaw: -28, pitch: 22, stickers: c.stickers, images: kit.images });
  } catch { /* leave blank */ }
  thumbCache.set(key, svg);
  return svg;
}
function roomThumb(id) {
  const key = `room|${id}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  let svg = '';
  try { svg = renderScene(compileKit(applyRoomType(kit, id)).faces3d, { yaw: -30, pitch: 24 }); } catch { /* blank */ }
  thumbCache.set(key, svg);
  return svg;
}

function addPiece(type) {
  const full = kitFull(kit, 'piece'); // undo, redo and a reload keep at most this many
  if (full) { toast(full); return; }
  const def = CATALOG[type];
  const item = placeNewItem(kit, { type, params: { ...def.defaults }, material: defaultMaterialFor(def, kit.materials) });
  kit.items.push(item);
  view.sel = { kind: 'item', index: kit.items.length - 1 };
  restructured();
  const name = def.label.charAt(0).toLowerCase() + def.label.slice(1); // "wall TV", not "wall tv"
  toast(`Added ${name}. ${view.tab === 'plan' ? 'Drag it on the plan' : 'Drag its handles'} to move it.`);
}
function addOpening(kind) {
  const full = kitFull(kit, 'opening');
  if (full) { toast(full); return; }
  const o = kind === 'door'
    ? { wall: 'right', kind: 'door', pos: Math.round(kit.room.depth / 2), sill: 0, width: 80, height: 200, trim: true }
    : { wall: 'back', kind: 'window', pos: Math.round(kit.room.width / 2), sill: 90, width: 60, height: 90, trim: true };
  // windows share the wall evenly, unless that would hang one over a wall piece or light: then it finds clear wall
  let spread = false;
  if (kind === 'door') kit.openings.push(o);
  else ({ spread } = addWindow(kit, o));
  view.sel = { kind: 'opening', index: kit.openings.length - 1 };
  restructured();
  toast(spread ? `Added a window and spaced the ${o.wall} wall's windows evenly.` : `Added a ${kind} to the ${o.wall} wall.`);
}

function drawerWith(title, body) {
  if (view.step !== 'design') setStep('design');
  const drawer = $('#drawer');
  drawer.replaceChildren(
    h('div', { class: 'drawer-head' }, h('h2', {}, title),
      h('button', { type: 'button', class: 'mm-btn mm-btn--sm mm-btn--quiet mm-btn--icon', 'data-action': 'close', 'aria-label': 'Close', onclick: closeDrawer }, ic('close'))),
    body);
  drawer.hidden = false;
  $('#rail-pieces').setAttribute('aria-expanded', 'true');
}
function openDrawer() {
  drawerWith('Add a piece', pieceLibrary({ view, addPiece, thumb: itemThumb, makePiece: () => openBuilder() })); // T1: piece library (search, difficulty, part counts) lives in src/ui/t1.js
  $('#t1-piece-search')?.focus(); // the drawer comes after the rest in tab order, so go into it
}

const { openBuilder } = createBuilderWiring({ // the piece builder in the drawer
  getKit: () => kit, view, drawerWith, openDrawer, closeDrawer, addPiece, restructured, toast,
  undoToast: (msg) => hist.undoToast(msg), forgetThumbs: (id) => { for (const key of thumbCache.keys()) if (key.startsWith(`${id}|`)) thumbCache.delete(key); },
});

function closeDrawer() {
  const drawer = $('#drawer');
  if (!drawer || drawer.hidden) return;
  const a = document.activeElement;
  const refocus = !a || a === document.body || drawer.contains(a); // focus was in the drawer: back onto its button
  drawer.hidden = true;
  drawer.replaceChildren();
  $('#rail-pieces').setAttribute('aria-expanded', 'false');
  if (refocus) $('#rail-pieces').focus();
}

// -------------------------------------------------------------------- header
function renderSummary() {
  const { parts, sheets } = compiled;
  $('#summary').replaceChildren(
    h('span', {}, h('b', {}, parts.length), ' parts'),
    h('span', {}, h('b', {}, sheets.length), ` sheet${sheets.length === 1 ? '' : 's'}`),
    h('span', {}, '≈ ', h('b', {}, formatMinutes(sheets.reduce((t, s) => t + estimateCutMinutes(s, compiled.machine), 0)))),
  );
}

function renderChecks() {
  const s = checksSummary(compiled.warnings);
  const pill = $('#checks');
  pill.dataset.state = s.state;
  pill.querySelector('.txt').textContent = s.label;
  const items = s.items.map((it) => h('div', { class: `warn ${it.level === 'error' ? 'error' : 'warning'}` }, ic('alert'),
    h('div', {}, h('b', {}, it.title), it.times > 1 ? h('span', { class: 'times' }, ` ×${it.times}`) : null, it.hint ? h('small', {}, it.hint) : null)));
  const notes = s.notes.map((n) => h('div', { class: 'warn info' }, ic('info'), h('div', {}, n.msg)));
  $('#warnings').replaceChildren(
    ...(items.length ? items : [h('p', { class: 'checks-empty' }, 'Nothing to fix: every part fits its sheet and every joint is a cuttable size.')]),
    ...(notes.length ? [h('h3', {}, 'Tips'), ...notes] : []));
}
function showBuildError(err) {
  const pill = $('#checks');
  pill.dataset.state = 'danger';
  pill.querySelector('.txt').textContent = "Can't build";
  $('#warnings').replaceChildren(h('div', { class: 'warn error' }, ic('alert'), h('div', {}, h('b', {}, "This kit couldn't be built."), h('small', {}, err.message))));
}

function togglePop(btn, pop, open = pop.hidden) {
  pop.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
}
// The File menu, as its menu role promises: arrows move between its items
// (wrapping), Home and End jump, Enter or Space picks, Escape closes it back
// onto File, and Tab closes it and moves on.
const menuItems = () => [...$('#file-menu').querySelectorAll('[role=menuitem]')].filter((e) => !e.hidden);
function onMenuKey(ev) {
  const items = menuItems();
  const i = items.indexOf(document.activeElement);
  const go = (k) => { ev.preventDefault(); items[(k + items.length) % items.length]?.focus(); };
  if (ev.key === 'ArrowDown') go(i + 1);
  else if (ev.key === 'ArrowUp') go(i < 0 ? -1 : i - 1);
  else if (ev.key === 'Home') go(0);
  else if (ev.key === 'End') go(-1);
  else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePops(); $('#btn-file').focus(); }
  else if (ev.key === 'Tab') closePops();
  else if ((ev.key === 'Enter' || ev.key === ' ') && document.activeElement?.tagName === 'LABEL') { ev.preventDefault(); document.activeElement.click(); }
}
/** Close the popovers; refocus: focus that was in one (or on body) goes back to its button. */
function closePops({ refocus = false } = {}) {
  let closed = false, back = null;
  const a = document.activeElement;
  const lost = (p) => !a || a === document.body || $(p).contains(a);
  for (const [b, p] of [['#checks', '#checks-pop'], ['#btn-file', '#file-menu']]) {
    if (!$(p).hidden) { if (lost(p)) back = b; togglePop($(b), $(p), false); closed = true; }
  }
  if (!$('#share-pop').hidden) { if (lost('#share-pop')) back = '#btn-share'; $('#share-pop').hidden = true; closed = true; }
  if (refocus && back) $(back).focus();
  return closed;
}

// ---------------------------------------------------------------- main view
function renderView() {
  if (!compiled) return;
  const el = $('#view');
  if (view.step === 'make') return renderMake(el);
  if (view.step === 'build') return renderBuild(el, { kit, compiled });
  renderStage(el);
}

function segmented(label, options) {
  const current = view.views[view.step];
  return h('div', { class: 'mm-seg', role: 'group', 'aria-label': label },
    options.map(([id, text, ico]) => h('button', { type: 'button', 'data-view': id, 'aria-pressed': String(current === id), onclick: () => setStageView(id) }, ico ? ic(ico) : null, text)));
}

function renderStage(el) {
  const name = view.views[view.step];
  const key = `${view.step}:${name}`;
  if (el.dataset.key !== key || !el.firstChild) {
    el.dataset.key = key;
    const views = view.step === 'light'
      ? [['3d', 'Room', 'cube'], ['plan', 'Plan', 'plan'], ['wiring', 'Wiring', 'bulb']]
      : [['3d', '3D', 'cube'], ['plan', 'Plan', 'plan']];
    const bar = h('div', { class: 'stage-bar' }, segmented('View', views), h('span', { class: 'grow' }));
    if (name === '3d') el.replaceChildren(build3d(bar));
    else if (name === 'plan') el.replaceChildren(buildPlan(bar));
    else el.replaceChildren(h('div', { class: 'stage-wrap flow' }, bar, h('div', { class: 'wiring' })));
  }
  if (name === '3d') drawScene();
  else if (name === 'plan') drawPlan();
  else renderWiring(el.querySelector('.wiring'), { kit, compiled, turnLightsOn });
}

function build3d(bar) {
  const stage = h('div', { class: 'stage' });
  const yaw = h('input', { type: 'range', min: -80, max: 80, value: view.yaw, 'aria-label': 'Rotate', oninput: (e) => { view.yaw = Number(e.target.value); drawScene(); } });
  const pitch = h('input', { type: 'range', min: 5, max: 80, value: view.pitch, 'aria-label': 'Tilt', oninput: (e) => { view.pitch = Number(e.target.value); drawScene(); } });
  if (view.step === 'design') {
    const night = h('button', {
      id: 'night-toggle', type: 'button', class: 'mm-btn night-toggle', 'aria-pressed': String(view.night),
      onclick: () => { view.night = !view.night; night.setAttribute('aria-pressed', String(view.night)); night.lastChild.textContent = view.night ? 'Night' : 'Day'; drawScene(); },
    }, h('i'), view.night ? 'Night' : 'Day');
    bar.append(night);
  }
  bar.append(rendererToggle(drawScene)); // T6
  const foot = h('div', { class: 'stage-foot' },
    h('span', { class: 'mm-chip', 'data-stage-hint': '' }, stageHint()),
    h('div', { class: 'orbit' }, h('label', {}, 'Rotate', yaw), h('label', {}, 'Tilt', pitch)));
  let drag = null;
  const touching = new Set();
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') touching.add(e.pointerId);
    // a second finger is a pinch (zoom, src/ui/t6.js), not an orbit: the room stays put
    drag = touching.size > 1 ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    view.yaw = Math.max(-80, Math.min(80, drag.yaw + (e.clientX - drag.x) * 0.4));
    view.pitch = Math.max(5, Math.min(80, drag.pitch + (e.clientY - drag.y) * 0.3));
    yaw.value = view.yaw; pitch.value = view.pitch;
    drawScene();
  });
  const end = (e) => { touching.delete(e.pointerId); drag = null; };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  // T6: click a piece (Design) or a light (Light) to select it
  attachPicking(stage, (index, kind) => {
    if (index != null) select({ kind, index });
    else if (view.sel?.kind === kind || view.sel?.kind === 'led') select(null); // a click off them; a window picked from the list stays
  }, { picks: () => (view.step === 'design' ? 'item' : view.step === 'light' ? 'led' : null) });
  return h('div', { class: 'stage-wrap' }, stage, bar, foot);
}
// T6: move handles on the selected piece, redrawn after every draw of the 3D view
let inspectorFrame = 0;
function drawHandles(stage) {
  const wrap = stage.parentElement;
  if (!wrap || !compiled) return;
  const on = view.step === 'design' && view.tab === 'preview';
  drawGizmo(wrap, {
    stage, kit, faces: compiled.faces3d, sel: on ? view.sel : null, project: on ? stageProjector(stage) : null, grid: view.snap,
    preview: (xf, changes, item) => {
      const at = kit.items.indexOf(item);
      previewItem(stage, at >= 0 ? at : view.sel?.index, xf); // the dragged piece, even if the selection moved on
      // the inspector's position fields follow the drag, as on the plan; a
      // turn also shows where it lands once kept in the room, as on release
      if (xf && changes && 'rot' in changes) {
        const turns = (((changes.rot - (Number(item.rot) || 0)) / 90) % 4 + 4) % 4;
        const probe = { room: kit.room, items: [{ ...item }] };
        if (turns) rotateItem(probe, 0, turns);
        changes = { x: probe.items[0].x, y: probe.items[0].y, rot: probe.items[0].rot };
      }
      view.dragging = xf ? { item, changes } : null;
      if (!inspectorFrame) inspectorFrame = requestAnimationFrame(() => { inspectorFrame = 0; renderInspector({ keepScroll: true }); });
    },
    commit: (changes, item) => {
      view.dragging = null;
      const i = kit.items.indexOf(item); // the piece the drag began on, wherever it is now (or gone)
      if (i < 0) { renderInspector({ keepScroll: true }); drawScene(); return; } // gone (undone mid-drag): show the kit as it is
      if ('rot' in changes) { // one turn about the centre, kept in the room, as the Rotate button does
        const turns = (((changes.rot - (Number(item.rot) || 0)) / 90) % 4 + 4) % 4;
        if (turns) rotateItem(kit, i, turns);
      } else Object.assign(item, changes);
      restructured();
    },
  });
}
onStageDrawn(drawHandles);
window.addEventListener('resize', () => { if (view.tab === 'preview') drawScene(); });
// the stage can change size without the window (the layout reflowing): Realistic 3D re-renders itself, so follow it
const stageSize = new ResizeObserver((entries) => requestAnimationFrame(() => { for (const en of entries) if (en.target.isConnected) drawHandles(en.target); }));
onStageDrawn((stage) => { if (!stage.t6sizeWatched) { stage.t6sizeWatched = true; stageSize.observe(stage); } });

/** What the 3D view's hint says; it follows the room (no pieces, no lights, lights off) and the hand (a finger can't scroll or press keys). */
function stageHint() {
  const text = mouseHint();
  if (!globalThis.matchMedia?.('(pointer: coarse)').matches) return text;
  return text.replace(' (Alt: no snap) · R turn · D duplicate · Del remove', '')
    .replace('scroll to zoom', 'pinch to zoom').replace(/\bclick\b/g, 'tap');
}
function mouseHint() {
  if (view.step === 'light') {
    const lit = compiled?.lighting;
    if (!kit.lighting.leds.length && !shellWiresLights(kit)) return 'No lights yet: add one in the panel · drag to orbit';
    if (!kit.lighting.enabled || !lit?.enabled) return 'Lights are off: turn them on in the panel · drag to orbit · click a light to select it';
    return 'The lights as they glow · drag to orbit · click a light to select it';
  }
  if (!kit.items.length && !kit.shell) return 'Drag to orbit · scroll to zoom · add a piece from the Pieces drawer';
  return 'Drag to orbit · scroll to zoom · click a piece, then drag its handles (Alt: no snap) · R turn · D duplicate · Del remove';
}

function drawScene() {
  const stage = document.querySelector('.stage');
  if (!stage || !compiled) return;
  const hint = document.querySelector('[data-stage-hint]');
  if (hint) { const t = stageHint(); if (hint.textContent !== t) hint.textContent = t; }
  const night = view.step === 'light' || view.night;
  stage.classList.toggle('night', night);
  // stickers: a custom piece's pictures on its faces (the SVG view draws them)
  drawStage(stage, compiled.faces3d, night === view.night ? view : { ...view, night }, kit, compiled.stickers); // T6
}

// ------------------------------------------------------------------ views
// Make, Start and share links (views/, app/); Wiring and Build take the kit
// and its parts each time they draw
const { renderMake, exportZip } = createMakeView({ getKit: () => kit, getCompiled: () => compiled, changed, restructured });
const { replaceKit, buildStart, openStart } = createStart({
  getKit: () => kit, setKit: (next) => { kit = next; }, view, undoToast: (msg) => hist.undoToast(msg),
  restructured, closeDrawer, closePops, thumbCache, roomThumb,
});
const { shareLink, openSharedHash } = createSharing({
  getKit: () => kit, setKit: (next) => { kit = next; }, view, hist, hadStoredKit,
  restructured, closeDrawer, closePops, thumbCache,
});

// ------------------------------------------------------------------- init
async function init() {
  await openSharedHash(location.hash, { atStart: true });
  // a share link pasted into a tab that already has the studio open
  window.addEventListener('hashchange', () => { openSharedHash(location.hash); });
  window.mimimaker = { get kit() { return kit; }, get compiled() { return compiled; }, refresh: () => restructured(), stats };

  $('#brand-mark').innerHTML = MARK;
  document.querySelectorAll('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
  buildStart();

  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.checks-wrap, .menu-wrap, #share-pop, #btn-share')) closePops();
  });
  document.querySelectorAll('.mm-steps [data-step]').forEach((b) => b.addEventListener('click', () => setStep(b.dataset.step)));
  $('#checks').addEventListener('click', () => { const open = $('#checks-pop').hidden; closePops(); togglePop($('#checks'), $('#checks-pop'), open); });
  $('#btn-file').addEventListener('click', (e) => {
    const open = $('#file-menu').hidden;
    closePops();
    togglePop($('#btn-file'), $('#file-menu'), open);
    if (open && e.detail === 0) menuItems()[0]?.focus(); // opened by keyboard: onto its first item
  });
  $('#file-menu').addEventListener('keydown', onMenuKey);
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-redo').addEventListener('click', redo);
  $('#btn-share').addEventListener('click', shareLink);
  $('#share-close').addEventListener('click', () => { $('#share-pop').hidden = true; $('#btn-share').focus(); });
  // Start, Submit and Creator bundle open from File menu items, which close
  // (and so lose focus) first: when the dialog closes, focus goes back to File
  for (const id of ['#start', '#submit', '#bundle']) {
    // after the browser's own focus restore, which aims at the hidden menu item
    $(id).addEventListener('close', () => setTimeout(() => {
      const a = document.activeElement;
      if (!a || a === document.body || $('#file-menu').contains(a) || $(id).contains(a)) $('#btn-file').focus();
    }, 0));
  }
  $('#share-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#share-url').value); $('#share-note').textContent = 'Copied.'; } catch { $('#share-url').select(); }
  });
  $('#rail-pieces').addEventListener('click', () => ($('#drawer').hidden ? openDrawer() : closeDrawer()));
  $('#rail-window').addEventListener('click', () => addOpening('window'));
  $('#rail-room').addEventListener('click', () => { closeDrawer(); select(null); });

  const nameInput = $('#kit-name');
  nameInput.value = kit.name;
  // the name changes no part, so typing it saves without recompiling the kit
  nameInput.addEventListener('input', () => {
    kit.name = nameInput.value;
    saveKit(kit);
    if (view.step === 'build' || view.step === 'make') renderView(); // the guide's title, the sheet files' titles
    hist.scheduleCommit();
  });
  $('#btn-new').addEventListener('click', openStart);
  $('#btn-submit').addEventListener('click', () => { closePops(); openSubmitDialog($('#submit'), kit, { h, download, ic }); }); // T7
  $('#btn-bundle').addEventListener('click', () => { closePops(); openBundleDialog($('#bundle'), kit, { h, download, ic, bundle: creatorBundle, zip: makeZip }); }); // T7
  $('#btn-save').addEventListener('click', () => { closePops(); download(`${slug(kit.name)}.json`, JSON.stringify(kit, null, 2), 'application/json'); });
  $('#file-open').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    closePops();
    try {
      const raw = unwrapKitFile(JSON.parse(await file.text())); // T7: kits/ files open too
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { toast(NOT_A_KIT, 'error'); e.target.value = ''; return; }
      // a saved kit is the same room again: it keeps its id, and so its build progress
      replaceKit(normalizeKit(raw), `Opened ${file.name}.`, { keepId: typeof raw?.id === 'string' && !!raw.id });
    } catch (err) {
      toast(`That file couldn't be opened: ${err.message}`, 'error');
    }
    e.target.value = '';
  });
  syncTab();
  update({ sidebar: true });
}

init();
