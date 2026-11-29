// The inspector's form controls: number, select and checkbox fields, and the
// collapsible sections they sit in.

import { h } from './dom.js';

/**
 * A number field. While typing, only a value inside the limits is applied
 * (typing "200" passes through "2", which mustn't build a 2 cm room). On
 * leaving the field, an out-of-range value is pulled to the nearest limit and
 * an empty or unreadable one goes back to the last value, and the field shows
 * the result.
 */
export function numberField(label, value, onChange, { min, max, step = 1, unit } = {}) {
  const lo = min ?? -Infinity, hi = max ?? Infinity;
  let last = value;
  const apply = (v) => { if (v !== last) { last = v; onChange(v); } };
  const input = h('input', {
    type: 'number', value, min, max, step, inputmode: 'decimal',
    oninput: (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v) && v >= lo && v <= hi) apply(v); },
    onchange: (e) => {
      const v = parseFloat(e.target.value);
      const next = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : last;
      if (next !== v) e.target.value = next ?? '';
      if (Number.isFinite(next)) apply(next);
    },
  });
  return h('label', { class: 'field' }, label, unit ? h('span', { class: 'unit-wrap' }, input, h('span', { class: 'unit' }, unit)) : input);
}

/** A select; `options` are [value, text] pairs. A select with no visible label (beside its checkbox) still needs `ariaLabel`. */
export function selectField(label, value, options, onChange, { ariaLabel } = {}) {
  const sel = h('select', { onchange: (e) => onChange(e.target.value), 'aria-label': ariaLabel },
    options.map(([v, text]) => h('option', { value: v, selected: String(v) === String(value) }, text)));
  return h('label', { class: 'field' }, label, sel);
}

export function checkField(label, checked, onChange) {
  return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }), label);
}

const sectionOpen = new Map(); // sections the viewer opened or closed, by title, kept across rebuilds

/** A collapsible inspector section; remembers whether the viewer opened it. */
export function section(title, body, { open = true, count } = {}) {
  const d = h('details', { class: 'section', open: sectionOpen.has(title) ? sectionOpen.get(title) : open },
    h('summary', {}, title, count != null ? h('span', { class: 'count' }, count) : null),
    h('div', { class: 'section-body' }, body));
  d.addEventListener('toggle', () => sectionOpen.set(title, d.open));
  return d;
}
