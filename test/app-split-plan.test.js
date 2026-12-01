// app.js split, part C: the floor plan editor (picking, plan actions, nudging,
// dragging) and the keyboard shortcuts live in src/views/plan.js. It gets the
// app's state and actions through a context and never imports app.js back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultKit, CATALOG } from '../src/catalog.js';
import { collisions } from '../src/plan.js';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

const MOVED = ['selectedEntity', 'drawPlan', 'planReach', 'planAction', 'nudge', 'entityHeight', 'entityWidth', 'buildPlan', 'onKey'];

test('src/views/plan.js holds the floor plan editor and the shortcuts, and exports createPlanEditor', () => {
  const mod = src('views/plan.js');
  assert.match(mod, /^export function createPlanEditor\(/m);
  for (const name of MOVED) assert.match(mod, new RegExp(`function ${name}\\(`), `${name} is in the plan module`);
  assert.doesNotMatch(mod, /from '\.\.\/app\.js'/, 'no import of app.js');
  assert.doesNotMatch(mod, /(^|[^\w.$])kit\./m, 'reads the kit through getKit()');
});

test('app.js builds the plan editor from the module instead of keeping it', () => {
  const app = src('app.js');
  for (const name of MOVED) assert.doesNotMatch(app, new RegExp(`^(async )?function ${name}\\(`, 'm'), `app.js no longer defines ${name}`);
  assert.match(app, /from '\.\/views\/plan\.js'/);
  assert.match(app, /createPlanEditor\(\{/);
});

// ------------------------------------------------------------ behaviour
const floorType = Object.keys(CATALOG).find((t) => CATALOG[t].placement === 'floor');
const wallType = Object.keys(CATALOG).find((t) => CATALOG[t].placement === 'wall');

async function editor() {
  const { createPlanEditor } = await import('../src/views/plan.js');
  const kit = defaultKit();
  kit.items = [
    { type: floorType, params: { ...CATALOG[floorType].defaults }, material: 'card110', x: 40, y: 40, rot: 0 },
    { type: wallType, params: { ...CATALOG[wallType].defaults }, material: 'card110', wall: 'back', pos: 60, elev: 100 },
  ];
  kit.openings = [{ kind: 'window', wall: 'left', pos: 50, sill: 80, width: 40, height: 50 }];
  kit.lighting.leds = [{ name: '', mount: 'ceiling', color: 'warm', x: 50, y: 50 }];
  const calls = { changed: 0, restructured: 0, toasts: [] };
  const view = { sel: null, tab: 'plan', step: 'design', snap: 5 };
  const ed = createPlanEditor({
    getKit: () => kit, view,
    select: (sel) => { view.sel = sel; },
    renderInspector: () => {}, markPlanPoint: () => {},
    changed: () => { calls.changed++; }, restructured: () => { calls.restructured++; },
    undoToast: (msg) => calls.toasts.push(msg),
    undo: () => {}, redo: () => {}, closePops: () => false, closeDrawer: () => {},
  });
  return { ed, kit, view, calls };
}

test('selectedEntity: the selected piece, opening or light, with its catalogue entry; nothing for a stale index', async () => {
  const { ed, kit, view } = await editor();
  assert.equal(ed.selectedEntity(), null);
  view.sel = { kind: 'item', index: 0 };
  const e = ed.selectedEntity();
  assert.equal(e.obj, kit.items[0]);
  assert.equal(e.def, CATALOG[floorType]);
  view.sel = { kind: 'opening', index: 0 };
  assert.equal(ed.selectedEntity().obj, kit.openings[0]);
  view.sel = { kind: 'led', index: 0 };
  assert.equal(ed.selectedEntity().obj, kit.lighting.leds[0]);
  view.sel = { kind: 'item', index: 9 };
  assert.equal(ed.selectedEntity(), null);
});

test('planAction: rotate turns a floor piece a quarter, duplicate copies it beside the original and selects the copy', async () => {
  const { ed, kit, view, calls } = await editor();
  view.sel = { kind: 'item', index: 0 };
  ed.planAction('rotate');
  assert.equal(kit.items[0].rot, 90);
  ed.planAction('duplicate');
  assert.equal(kit.items.length, 3);
  assert.deepEqual(view.sel, { kind: 'item', index: 1 });
  assert.equal(kit.items[1].type, floorType);
  assert.ok(kit.items[1].x !== kit.items[0].x || kit.items[1].y !== kit.items[0].y, 'the copy sits apart from the original');
  view.sel = { kind: 'item', index: 2 }; // the wall piece, now third
  ed.planAction('duplicate');
  assert.equal(kit.items[3].type, kit.items[2].type);
  assert.ok(!collisions(kit).some((pair) => pair.includes(3)), 'a wall copy hangs beside the original, not on it');
  assert.equal(calls.restructured, 3);
});

test('planAction: delete removes the selection and offers an undo toast that names it', async () => {
  const { ed, kit, view, calls } = await editor();
  view.sel = { kind: 'opening', index: 0 };
  ed.planAction('delete');
  assert.equal(kit.openings.length, 0);
  assert.equal(view.sel, null);
  assert.deepEqual(calls.toasts, ['Removed the opening.']);
  view.sel = { kind: 'led', index: 0 };
  ed.planAction('delete');
  assert.deepEqual(calls.toasts, ['Removed the opening.', 'Removed light L1.']);
  view.sel = { kind: 'item', index: 0 };
  ed.planAction('delete');
  assert.match(calls.toasts[2], new RegExp(`^Removed ${CATALOG[floorType].label.toLowerCase()}\\.$`));
  ed.planAction('delete'); // nothing selected now: nothing happens
  assert.equal(calls.toasts.length, 3);
});

test('nudge: moves a floor piece, a floor light, or a wall piece along its wall', async () => {
  const { ed, kit, view, calls } = await editor();
  view.sel = { kind: 'item', index: 0 };
  ed.nudge(5, 0);
  assert.equal(kit.items[0].x, 45);
  view.sel = { kind: 'led', index: 0 };
  ed.nudge(0, -3);
  assert.equal(kit.lighting.leds[0].y, 47);
  view.sel = { kind: 'item', index: 1 };
  ed.nudge(4, 0);
  assert.equal(kit.items[1].pos, 64, 'along the back wall, right is along');
  view.sel = { kind: 'opening', index: 0 };
  ed.nudge(0, 2);
  assert.equal(kit.openings[0].pos, 48, 'on the left wall, down the plan is toward the front');
  assert.equal(calls.changed, 4);
});
