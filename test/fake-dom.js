// Just enough of a document for the UI helpers to run in node: elements record
// their attributes, listeners and children, and fire() calls a listener.

export function fakeDocument() {
  const make = (tag) => ({
    tag, attrs: {}, children: [], listeners: {}, className: '', innerHTML: '', value: undefined, checked: undefined,
    nodeType: 1,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(k, f) { this.listeners[k] = f; },
    append(...c) { this.children.push(...c); },
    get open() { return this._open !== undefined ? this._open : 'open' in this.attrs; },
    set open(v) { this._open = v; },
  });
  return { createElement: make };
}

/** Run `fn` with a fake global document, then take it away. */
export async function withFakeDocument(fn) {
  const had = Object.hasOwn(globalThis, 'document');
  const before = globalThis.document;
  globalThis.document = fakeDocument();
  try { return await fn(); } finally { if (had) globalThis.document = before; else delete globalThis.document; }
}

/** Every element under `el` (depth first), `el` included. */
export function all(el) {
  return [el, ...(el.children || []).filter((c) => c && typeof c === 'object').flatMap(all)];
}
export const find = (el, tag) => all(el).find((e) => e.tag === tag);
export const fire = (el, type, event = {}) => el.listeners[type]({ target: el, ...event });
