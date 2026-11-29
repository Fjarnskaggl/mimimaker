// app.js split, part A: the field helpers, toasts, kit loading and saving, and
// undo history live in their own modules, which never import app.js back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { withFakeDocument, find, fire } from './fake-dom.js';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ------------------------------------------------------------ structure
test('the split-out modules exist, and none of them imports app.js', () => {
  const dirs = ['app', 'views'].filter((d) => existsSync(new URL(`../src/${d}/`, import.meta.url)));
  const files = [...dirs.flatMap((d) => readdirSync(new URL(`../src/${d}/`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`)),
    'ui/fields.js', 'ui/toast.js'];
  for (const f of ['app/kitio.js', 'app/history.js', 'ui/fields.js', 'ui/toast.js']) assert.ok(files.includes(f), `${f} exists`);
  for (const f of files) assert.doesNotMatch(src(f), /from '\.{1,2}\/(\.\.\/)?app\.js'/, `${f} doesn't import app.js`);
});

test('app.js uses the modules instead of keeping its own copies', () => {
  const app = src('app.js');
  for (const name of ['numberField', 'selectField', 'checkField', 'section', 'toast', 'normalizeKit', 'loadKit', 'saveKit', 'newKitId', 'replaceInPlace', 'commitNow', 'scheduleCommit', 'undoToast']) {
    assert.doesNotMatch(app, new RegExp(`^(async )?function ${name}\\(`, 'm'), `app.js no longer defines ${name}`);
  }
  // the field helpers are used by the screens split out of app.js (views/), not by app.js itself
  assert.ok(['views/inspector.js', 'views/make.js'].every((f) => /from '\.\.\/ui\/fields\.js'/.test(src(f))), 'the views use ui/fields.js');
  assert.match(app, /from '\.\/ui\/toast\.js'/);
  assert.match(app, /from '\.\/app\/kitio\.js'/);
  assert.match(app, /from '\.\/app\/history\.js'/);
});

// ------------------------------------------------------------ kit I/O
test('normalizeKit: an empty object becomes a complete kit with its own id', async () => {
  const { normalizeKit } = await import('../src/app/kitio.js');
  const k = normalizeKit({});
  assert.match(k.id, /^[0-9a-f]{16}$|^[a-z0-9]{8,}$/);
  assert.ok(k.room && k.room.width > 0 && Array.isArray(k.items) && Array.isArray(k.openings));
  assert.ok(k.materials.length > 0 && k.materials.every((m) => /^#/.test(m.color)));
  assert.equal(k.lighting.enabled, false);
  assert.notEqual(normalizeKit({}).id, k.id, 'each new kit gets a new id');
});

test('normalizeKit: keeps an id, remembers an id-less room\'s name for its build progress, and copies', async () => {
  const { normalizeKit } = await import('../src/app/kitio.js');
  assert.equal(normalizeKit({ id: 'abc', name: 'Den' }).id, 'abc');
  assert.equal('progressName' in normalizeKit({ id: 'abc', name: 'Den' }), false);
  assert.equal(normalizeKit({ name: 'Den' }).progressName, 'Den');
  const input = { name: 'Den', room: { width: 30 }, items: [], openings: [] };
  const before = structuredClone(input);
  const out = normalizeKit(input);
  assert.deepEqual(input, before, 'the input is not changed');
  assert.equal(out.room.width, 30);
  assert.ok(out.room.depth > 0, 'room fields fill in from the default');
});

test('normalizeKit: values from a link or a file that aren\'t safe are cleaned', async () => {
  const { normalizeKit } = await import('../src/app/kitio.js');
  const k = normalizeKit({
    materials: [{ id: 'chip2', name: 'Chip', color: '"/><img src=x>', thickness: 'x', sheet: [0, 1], tool: 'knife', kind: 'board' }],
    openings: [{ kind: 'window', wall: '<img>', pos: 1, elev: 1, width: 5, height: 5 }],
    items: [{ type: 'toString' }],
    lighting: { leds: [{ effect: 'fairy', bulbs: 'lots' }] },
  });
  assert.match(k.materials[0].color, /^#[0-9a-f]{3,8}$/i);
  assert.ok(k.materials[0].thickness > 0);
  assert.deepEqual(k.openings, []);
  assert.deepEqual(k.items, []);
  assert.equal(typeof k.lighting.leds[0].bulbs, 'number');
});

test('replaceInPlace keeps the object and makes it hold exactly the new fields', async () => {
  const { replaceInPlace } = await import('../src/app/kitio.js');
  const target = { a: 1, b: 2 };
  const same = target;
  replaceInPlace(target, { b: 3, c: 4 });
  assert.equal(target, same);
  assert.deepEqual(target, { b: 3, c: 4 });
});

test('loadKit and saveKit round-trip through storage, and survive storage that is missing, throws or holds junk', async () => {
  const { loadKit, saveKit, normalizeKit, STORE_KEY } = await import('../src/app/kitio.js');
  const had = Object.hasOwn(globalThis, 'localStorage');
  const before = globalThis.localStorage;
  const mem = new Map();
  try {
    globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
    assert.equal(loadKit(), null, 'nothing saved yet');
    const kit = normalizeKit({ name: 'Saved den' });
    saveKit(kit);
    assert.equal(JSON.parse(mem.get(STORE_KEY)).name, 'Saved den');
    assert.equal(loadKit().name, 'Saved den');
    mem.set(STORE_KEY, '{not json');
    assert.equal(loadKit(), null, 'junk reads as nothing saved');
    globalThis.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    assert.equal(loadKit(), null);
    assert.doesNotThrow(() => saveKit(kit));
  } finally {
    if (had) globalThis.localStorage = before; else delete globalThis.localStorage;
  }
});

// ------------------------------------------------------------ history
function harness(opts = {}) {
  let kit = { n: 0 };
  const applied = [];
  let changes = 0;
  return {
    get kit() { return kit; },
    set kit(v) { kit = v; },
    applied, get changes() { return changes; },
    opts: {
      getKit: () => kit,
      apply: (state) => { applied.push(state); kit = JSON.parse(state); },
      onChange: () => { changes++; },
      delay: 15,
      ...opts,
    },
  };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('history: commits, undoes and redoes whole kit states', async () => {
  const { createHistory } = await import('../src/app/history.js');
  const t = harness();
  const hist = createHistory(t.opts);
  hist.commitNow();
  t.kit = { n: 1 }; hist.commitNow();
  t.kit = { n: 2 }; hist.commitNow();
  assert.equal(hist.canUndo, true);
  hist.undo();
  assert.deepEqual(t.kit, { n: 1 });
  hist.undo();
  assert.deepEqual(t.kit, { n: 0 });
  assert.equal(hist.canUndo, false);
  hist.undo(); // nothing left: nothing applied
  assert.equal(t.applied.length, 2);
  hist.redo();
  assert.deepEqual(t.kit, { n: 1 });
  assert.ok(t.changes >= 5, 'told the app each time, so it can update its buttons');
});

test('history: a burst of edits becomes one step, and undo first records an edit still waiting', async () => {
  const { createHistory } = await import('../src/app/history.js');
  const t = harness();
  const hist = createHistory(t.opts);
  hist.commitNow();
  for (let n = 1; n <= 5; n++) { t.kit = { n }; hist.scheduleCommit(); }
  assert.equal(hist.pending, true);
  await wait(40);
  assert.equal(hist.pending, false);
  t.kit = { n: 6 }; hist.scheduleCommit();
  hist.undo(); // records n: 6 first, then steps back to n: 5
  assert.deepEqual(t.kit, { n: 5 });
  hist.undo();
  assert.deepEqual(t.kit, { n: 0 }, 'the burst was one step');
});

test('history: restoring is true while a state is applied, so the app does not record the restore as an edit', async () => {
  const { createHistory } = await import('../src/app/history.js');
  let seen = null;
  const t = harness();
  const hist = createHistory({ ...t.opts, apply: (s) => { seen = hist.restoring; t.kit = JSON.parse(s); } });
  hist.commitNow(); t.kit = { n: 1 }; hist.commitNow();
  hist.undo();
  assert.equal(seen, true);
  assert.equal(hist.restoring, false);
});

test('history: an undo toast undoes only its own change, and is withdrawn once history moves on', async () => {
  const { createHistory } = await import('../src/app/history.js');
  const toasts = [];
  const fakeToast = (msg, { action }) => {
    const button = { removed: false, remove() { this.removed = true; } };
    const el = { isConnected: true, querySelector: () => (button.removed ? null : button) };
    toasts.push({ msg, label: action[0], click: action[1], button, el });
    return el;
  };
  const t = harness();
  const hist = createHistory({ ...t.opts, toast: fakeToast });
  hist.commitNow();
  t.kit = { n: 1 }; hist.commitNow();
  hist.undoToast('Removed the table.');
  assert.equal(toasts[0].label, 'Undo');
  toasts[0].click();
  assert.deepEqual(t.kit, { n: 0 }, 'undid its change');

  t.kit = { n: 2 }; hist.commitNow();
  hist.undoToast('Opened a link.', 'Back to mine');
  assert.equal(toasts[1].label, 'Back to mine');
  t.kit = { n: 3 }; hist.scheduleCommit(); // another edit, still waiting
  toasts[1].click();
  assert.deepEqual(t.kit, { n: 3 }, 'the later edit stays');
  assert.equal(toasts[1].button.removed, true, 'its button is withdrawn');
});

// ------------------------------------------------------------ fields
test('numberField: applies in-range values while typing, clamps on leaving, and keeps the last value for junk', async () => {
  await withFakeDocument(async () => {
    const { numberField } = await import('../src/ui/fields.js');
    const got = [];
    const label = numberField('Width', 50, (v) => got.push(v), { min: 20, max: 100, unit: 'cm' });
    const input = find(label, 'input');
    assert.equal(input.attrs.min, '20');
    assert.equal(input.attrs.max, '100');
    input.value = '5'; fire(input, 'input');
    assert.deepEqual(got, [], 'not applied while out of range');
    fire(input, 'change');
    assert.deepEqual(got, [20]);
    assert.equal(input.value, 20, 'the field shows the limit');
    input.value = '70'; fire(input, 'input');
    assert.deepEqual(got, [20, 70]);
    input.value = ''; fire(input, 'change');
    assert.equal(input.value, 70, 'empty goes back to the last value');
    assert.deepEqual(got, [20, 70]);
  });
});

test('selectField, checkField and section build the controls the inspector uses', async () => {
  await withFakeDocument(async () => {
    const { selectField, checkField, section } = await import('../src/ui/fields.js');
    const picked = [];
    const sel = find(selectField('', 'b', [['a', 'A'], ['b', 'B']], (v) => picked.push(v), { ariaLabel: 'Floor covering material' }), 'select');
    assert.equal(sel.attrs['aria-label'], 'Floor covering material');
    sel.value = 'a'; fire(sel, 'change');
    assert.deepEqual(picked, ['a']);
    const checks = [];
    const box = find(checkField('Ceiling', true, (v) => checks.push(v)), 'input');
    assert.equal(box.checked, true);
    box.checked = false; fire(box, 'change');
    assert.deepEqual(checks, [false]);
    // a section remembers being closed, by title
    const d = section('Lights test', []);
    d.open = false; d.listeners.toggle();
    assert.equal(section('Lights test', []).attrs.open, undefined, 'stays closed when rebuilt');
  });
});
