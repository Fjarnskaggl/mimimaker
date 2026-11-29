// Build step: the printable assembly guide and the step-by-step companion.

import { guideHTML } from '../guide.js';
import { h } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import { buildCompanion } from '../ui/t4.js';
import { download, slug, inArtifact } from '../app/files.js';

/** Fill `el` with the guide for the kit on screen. */
export function renderBuild(el, { kit, compiled }) {
  const html = guideHTML(kit, compiled);
  // sandboxed: the guide runs no script (it has none), so kit text in it can't
  // either; same-origin and modals let the Print button call its print()
  const frame = h('iframe', { class: 'guide-frame', title: 'Assembly guide', sandbox: 'allow-same-origin allow-modals' });
  frame.srcdoc = html;
  el.dataset.key = 'build';
  el.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'guide-tools' },
      h('h2', {}, 'Build'),
      inArtifact ? null : h('button', { type: 'button', class: 'mm-btn', onclick: () => frame.contentWindow?.print() }, 'Print guide'),
      h('button', { type: 'button', class: 'mm-btn', onclick: () => download(`${slug(kit.name)}-guide.html`, html, 'text/html') }, ic('download'), 'Download guide')),
    frame));
  buildCompanion(el.querySelector('.page'), kit, compiled); // T4
}
