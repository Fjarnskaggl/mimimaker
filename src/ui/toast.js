// Short confirmations at the bottom of the screen (#toasts).

import { h } from './dom.js';
import { ic } from './icons.js';

/**
 * Show a toast. `opts` is a level ('error') or { level, action }, where
 * `action` is [label, fn] (e.g. Undo): the button runs fn and closes the
 * toast. At most three show at once. Returns the toast element.
 */
export function toast(msg, opts = {}) {
  if (typeof opts === 'string') opts = { level: opts };
  const el = h('div', { class: `mm-toast${opts.level === 'error' ? ' error' : ''}`, role: 'status' },
    opts.level === 'error' ? ic('alert') : null,
    h('span', {}, msg),
    opts.action ? h('button', { type: 'button', onclick: () => { el.remove(); opts.action[1](); } }, opts.action[0]) : null);
  const box = document.querySelector('#toasts');
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), opts.action || opts.level === 'error' ? 6000 : 4000);
  return el;
}
