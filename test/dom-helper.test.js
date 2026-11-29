// One small DOM helper for the whole UI (src/ui/dom.js), instead of a copy in
// app.js and each panel module that had drifted apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('only src/ui/dom.js builds elements from a tag and attributes; the UI modules import it', () => {
  const files = ['app.js', ...readdirSync(new URL('../src/ui/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `ui/${f}`)];
  const makers = files.filter((f) => /document\.createElement\(tag\)/.test(src(f)));
  assert.deepEqual(makers, ['ui/dom.js']);
  for (const f of ['app.js', 'ui/t1.js', 'ui/t3.js', 'ui/t4.js', 'ui/t5.js']) {
    assert.match(src(f), /import \{[^}]*\bh\b[^}]*\} from '\.{1,2}\/(ui\/)?dom\.js'/, `${f} imports h`);
  }
});

/** Just enough of a document for h(). */
function fakeDocument() {
  const make = (tag) => ({
    tag, attrs: {}, children: [], listeners: {}, className: '', innerHTML: '', value: undefined, checked: undefined,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(k, f) { this.listeners[k] = f; },
    append(...c) { this.children.push(...c); },
    nodeType: 1,
  });
  return { createElement: make };
}

test('h(): classes, properties, listeners and attributes; null, false and missing values are left out', async () => {
  globalThis.document = fakeDocument();
  try {
    const { h } = await import('../src/ui/dom.js');
    const click = () => {};
    const child = h('span');
    const e = h('input', {
      class: 'a b', value: 'x', checked: true, onclick: click, 'aria-label': 'Name', min: undefined, max: null, hidden: false, disabled: true, step: 0,
    }, 'text', null, false, [child, 'more'], 0);
    assert.equal(e.className, 'a b');
    assert.equal(e.value, 'x');
    assert.equal(e.checked, true);
    assert.equal(e.listeners.click, click);
    assert.deepEqual(e.attrs, { 'aria-label': 'Name', disabled: '', step: '0' });
    assert.deepEqual(e.children, ['text', child, 'more', '0']);
    assert.equal(h('div', { html: '<b>x</b>' }).innerHTML, '<b>x</b>');
    assert.deepEqual(h('p', null, 'ok').children, ['ok'], 'no attributes at all is fine');
  } finally {
    delete globalThis.document;
  }
});
