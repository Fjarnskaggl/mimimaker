// The floor plan editor: picking, the plan's own actions (turn, duplicate,
// remove), nudging, dragging with snapping, and the keyboard shortcuts the
// plan and Design's 3D view share. It edits the kit the app holds, through
// the context the app passes in.

import { h } from '../ui/dom.js';
import { CATALOG, itemSize } from '../catalog.js';
import { collisions, moveItem, rotateItem, slideOnWall, snap, itemParams, snapFloorMove, snapWallMove } from '../plan.js';
import { planSVG, posOnWall } from '../planview.js';
import { kitFull } from '../app/kitio.js';

/**
 * ctx: getKit (the kit on screen, read each time), view (the app's view
 * state), select(sel), renderInspector(opts), markPlanPoint(), changed() and
 * restructured() (recompile, and redraw the views, or also the inspector),
 * undoToast(msg), toast(msg), undo(), redo(), closePops() (true if a popover was
 * open) and closeDrawer().
 */
export function createPlanEditor({ getKit, view, select, renderInspector, markPlanPoint, changed, restructured, undoToast, toast, undo, redo, closePops, closeDrawer }) {
  function selectedEntity() {
    const s = view.sel;
    if (!s) return null;
    if (s.kind === 'item') return getKit().items[s.index] ? { ...s, obj: getKit().items[s.index], def: CATALOG[getKit().items[s.index].type] } : null;
    if (s.kind === 'opening') return getKit().openings[s.index] ? { ...s, obj: getKit().openings[s.index] } : null;
    if (s.kind === 'led') return getKit().lighting.leds[s.index] ? { ...s, obj: getKit().lighting.leds[s.index] } : null;
    return null;
  }
  const isFloorItem = (e) => e?.kind === 'item' && e.def?.placement === 'floor';

  function drawPlan(guides = []) {
    const host = document.querySelector('.plan-canvas');
    if (!host) return;
    const clashes = new Set(collisions(getKit()).flat());
    host.innerHTML = planSVG(getKit(), { selected: view.sel, clashes, guides });
    markPlanPoint();
  }

  /** Snap reach: about 8 screen px, in plan cm. */
  function planReach(canvas) {
    const k = canvas.querySelector('svg')?.getScreenCTM()?.a;
    return k > 0 ? 8 / k : 3;
  }

  function planAction(action) {
    const e = selectedEntity();
    if (!e) return;
    if (action === 'rotate' && isFloorItem(e)) rotateItem(getKit(), e.index);
    if (action === 'duplicate' && e.kind === 'item') {
      const full = kitFull(getKit(), 'piece'); // undo, redo and a reload keep at most this many
      if (full) { toast(full); return; }
      const copy = structuredClone(e.obj);
      if (e.def.placement === 'floor') { copy.x = (copy.x ?? 0) + 10; copy.y = (copy.y ?? 0) + 10; } else copy.pos = (copy.pos ?? 0) + 10;
      getKit().items.splice(e.index + 1, 0, copy);
      if (e.def.placement === 'floor') moveItem(getKit(), e.index + 1, copy.x, copy.y);
      view.sel = { kind: 'item', index: e.index + 1 };
    }
    if (action === 'delete') {
      const list = e.kind === 'item' ? getKit().items : e.kind === 'opening' ? getKit().openings : getKit().lighting.leds;
      const name = e.kind === 'item' ? e.def?.label.toLowerCase() : e.kind === 'opening' ? 'the opening' : `light L${e.index + 1}`;
      list.splice(e.index, 1);
      view.sel = null;
      restructured();
      undoToast(`Removed ${name}.`);
      return;
    }
    restructured();
  }

  function nudge(dx, dy) {
    const e = selectedEntity();
    if (!e) return;
    if (isFloorItem(e)) moveItem(getKit(), e.index, (e.obj.x ?? 0) + dx, (e.obj.y ?? 0) + dy);
    else if (e.kind === 'led' && e.obj.mount !== 'wall') { e.obj.x = (e.obj.x ?? 0) + dx; e.obj.y = (e.obj.y ?? 0) + dy; }
    else if (e.obj.wall) {
      const along = e.obj.wall === 'back' ? dx : -dy;
      slideOnWall(e.obj, (e.obj.pos ?? 0) + along, getKit().room, { width: entityWidth(e) });
    }
    changed();
  }

  function entityHeight(e) {
    if (e.kind === 'opening') return e.obj.height;
    if (e.kind === 'item') return itemSize(e.obj.type, itemParams(e.obj))[2];
    return 0;
  }

  function entityWidth(e) {
    if (e.kind === 'opening') return e.obj.width;
    if (e.kind === 'item') return itemSize(e.obj.type, itemParams(e.obj))[0];
    return 0;
  }

  function buildPlan(bar) {
    const canvas = h('div', { class: 'plan-canvas', tabindex: '0', 'aria-label': 'Floor plan editor' });
    bar.append(h('label', { class: 'snap' }, 'Snap',
      h('select', { 'aria-label': 'Snap to grid', onchange: (e) => { view.snap = Number(e.target.value); } },
        [[0, 'Off'], [1, '1 cm'], [5, '5 cm'], [10, '10 cm']].map(([v, t]) => h('option', { value: v, selected: v === view.snap }, t)))));
    const foot = h('div', { class: 'stage-foot' }, h('span', { class: 'mm-chip' },
      'Drag to move · ', h('kbd', {}, 'R'), ' turn · ', h('kbd', {}, 'D'), ' duplicate · ', h('kbd', {}, 'Del'), ' remove · Alt: no snap'));
    canvas.addEventListener('pointerdown', (ev) => {
      const target = ev.target.closest('[data-index],[data-oi],[data-li]');
      if (!target) { select(null); return; }
      const kind = target.dataset.index != null ? 'item' : target.dataset.oi != null ? 'opening' : 'led';
      const index = Number(target.dataset.index ?? target.dataset.oi ?? target.dataset.li);
      const same = view.sel?.kind === kind && view.sel.index === index;
      view.sel = { kind, index };
      renderInspector({ keepScroll: same }); // grabbing the selected piece again keeps the sidebar where it was
      const e = selectedEntity();
      // The plan re-renders while dragging, so always measure against the
      // SVG that is on screen now (a detached one has no screen position).
      const toPlan = (cx, cy) => {
        const svg = canvas.querySelector('svg');
        const pt = svg.createSVGPoint();
        pt.x = cx; pt.y = cy;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        return [p.x, p.y];
      };
      const p0 = toPlan(ev.clientX, ev.clientY);
      const start = { x: e.obj.x ?? 0, y: e.obj.y ?? 0, pos: e.obj.pos ?? 0 };
      const grab = e.obj.wall ? posOnWall(e.obj.wall, p0, getKit().room) - start.pos : 0; // keep the grab point under the pointer
      const reach = planReach(canvas);
      let moved = false, frame = 0, guides = [];
      const paint = () => { // once per frame: the plan, its guides and the inspector's position fields
        frame = 0;
        drawPlan(guides);
        renderInspector({ keepScroll: true });
      };
      const onMove = (mv) => {
        const p = toPlan(mv.clientX, mv.clientY);
        const dx = p[0] - p0[0], dy = p[1] - p0[1];
        if (!moved && Math.hypot(dx, dy) < 1) return;
        moved = true;
        const free = mv.altKey || !view.snap; // Snap Off means no pull to pieces or walls either
        const step = free ? 0 : view.snap;
        guides = [];
        if (isFloorItem(e)) {
          const r = snapFloorMove(getKit(), index, start.x + dx, start.y + dy, { grid: step, reach, free });
          e.obj.x = r.x; e.obj.y = r.y; guides = r.guides;
        } else if (e.obj.wall && (e.kind !== 'led' || e.obj.mount === 'wall')) {
          const hgt = entityHeight(e);
          const elev = e.kind === 'opening' ? (e.obj.sill ?? 0) + hgt / 2 : e.obj.elev ?? 0;
          const r = snapWallMove(getKit(), { kind, index }, posOnWall(e.obj.wall, p, getKit().room) - grab, elev,
            { w: entityWidth(e), h: hgt, grid: step, reach, free });
          e.obj.pos = r.pos; guides = r.guides.filter((g) => g.axis === 'pos'); // the plan shows positions along the wall
        } else if (e.kind === 'led') {
          e.obj.x = Math.min(Math.max(snap(start.x + dx, step), 0), getKit().room.width);
          e.obj.y = Math.min(Math.max(snap(start.y + dy, step), 0), getKit().room.depth);
        }
        if (!frame) frame = requestAnimationFrame(paint);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        cancelAnimationFrame(frame);
        if (moved) restructured(); else drawPlan();
        canvas.focus({ preventScroll: true });
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp); // a touch taken over by the browser ends the drag too
      ev.preventDefault();
      drawPlan();
    });
    return h('div', { class: 'stage-wrap' }, canvas, bar, foot);
  }

  // <body> (or the inspector's heading, where focus lands when a pick or a
  // rebuild takes its control away) counts as "in the 3D view" only while the
  // person last pressed or moved the pointer on the stage: focus that fell
  // there from the inspector or a closed popover must not nudge, turn or remove
  const restingFocus = (t) => t === document.body || !!t?.matches?.('#sidebar .insp-title');
  let stageLast = true;
  if (typeof document !== 'undefined') {
    const onStage = (ev) => !!ev.target?.closest?.('.stage-wrap'); // the stage and its 3D handles
    document.addEventListener('pointerdown', (ev) => { stageLast = onStage(ev); }, true);
    document.addEventListener('pointermove', (ev) => { if (!stageLast && onStage(ev)) stageLast = true; }, { passive: true });
    // (the heading taking focus back after a rebuild is not a move of its own)
    document.addEventListener('focusin', (ev) => { if (!restingFocus(ev.target)) stageLast = !!ev.target?.closest?.('.stage'); });
  }

  function onKey(ev) {
    const tag = ev.target?.tagName;
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    // an open dialog (Start, Creator bundle, Submit) owns the keyboard: Escape
    // closes it, and the room behind it takes no shortcuts
    const dialogOpen = !!document.querySelector('dialog[open]');
    if (ev.key === 'Escape') {
      if (dialogOpen) return; // the dialog closes itself
      if (closePops()) return;
      if (!document.querySelector('#drawer').hidden) { closeDrawer(); return; }
      if (typing) ev.target.blur();
      if (view.sel) select(null);
      return;
    }
    const mod = ev.ctrlKey || ev.metaKey;
    const key = (ev.key || '').toLowerCase(); // autofill and some extensions send keydowns without a key
    // a checkbox, radio or select has no text of its own to undo, so the app's
    // undo works there too, the same as the Undo button
    const textEntry = tag === 'TEXTAREA' || (tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|color)$/.test(ev.target.type));
    if (mod && !textEntry && !dialogOpen && (key === 'z' || key === 'y')) { ev.preventDefault(); key === 'y' || ev.shiftKey ? redo() : undo(); return; }
    if (typing || dialogOpen) return;
    if (mod || ev.altKey) return;
    // the plan and Design's 3D view share the shortcuts; in 3D only while nothing
    // else has focus, so a focused list button keeps its own keys
    const in3d = view.tab === 'preview' && view.step === 'design' && ((restingFocus(ev.target) && stageLast) || ev.target?.closest?.('.stage'));
    if (view.tab !== 'plan' && !in3d) return;
    const step = ev.shiftKey ? 10 : 1;
    const actions = {
      r: () => planAction('rotate'), d: () => planAction('duplicate'),
      delete: () => planAction('delete'), backspace: () => planAction('delete'),
      arrowleft: () => nudge(-step, 0), arrowright: () => nudge(step, 0), arrowup: () => nudge(0, -step), arrowdown: () => nudge(0, step),
    };
    if (actions[key] && view.sel) { ev.preventDefault(); actions[key](); }
  }

  return { selectedEntity, drawPlan, planAction, nudge, buildPlan, onKey };
}
