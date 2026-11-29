// app.js split, part B: the inspector (room, piece, opening, light and
// lighting panels) lives in src/views/inspector.js. It gets the app's state
// and actions through a context object and never imports app.js back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

const PANELS = ['inspHead', 'roomInspector', 'roomSection', 'itemInspector', 'openingInspector', 'ledInspector', 'lightingInspector', 'lightingInspectorPower', 'powerWallField', 'lightsOffNotice', 'addLed', 'materialHint'];

test('src/views/inspector.js holds the inspector panels and exports createInspector', () => {
  const mod = src('views/inspector.js');
  assert.match(mod, /^export function createInspector\(/m);
  for (const name of PANELS) assert.match(mod, new RegExp(`function ${name}\\(`), `${name} is in the inspector module`);
  assert.doesNotMatch(mod, /from '\.\.\/app\.js'/, 'no import of app.js');
  assert.doesNotMatch(mod, /(^|[^\w.$])kit\./m, 'reads the kit through getKit(), never a stale copy');
});

test('app.js builds the inspector from the module instead of keeping the panels', () => {
  const app = src('app.js');
  for (const name of [...PANELS, 'renderInspector', 'refreshCircuit', 'markPlanPoint']) {
    assert.doesNotMatch(app, new RegExp(`^(async )?function ${name}\\(`, 'm'), `app.js no longer defines ${name}`);
  }
  assert.match(app, /from '\.\/views\/inspector\.js'/);
  assert.match(app, /createInspector\(\{/);
});

test('the icon helper is shared, not redefined', () => {
  assert.match(src('ui/icons.js'), /export const ic = /);
  for (const f of ['app.js', 'ui/toast.js', 'views/inspector.js']) assert.doesNotMatch(src(f), /const ic = /, `${f} uses ui/icons.js`);
});
