// The one small DOM helper the UI builds with (app.js and the panel modules).

/**
 * An element: h('button', { class, onclick, 'aria-label': … }, ...children).
 * `class` sets the class name, `html` the inner HTML, `on…` adds a listener,
 * `value` and `checked` set the property; anything else is an attribute (true
 * gives an empty one). Attributes and children that are null, undefined or
 * false are left out; children may be nested arrays, nodes or text.
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

/** An element from an SVG or HTML string (icons, Mimi). */
export function frag(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstChild;
}
