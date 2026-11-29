// Light step, Wiring view: the room unfolded from behind (the side you wire
// on), with each LED's route, hole and lead length.

import { ledMapSVG, ledRows } from '../ledmap.js';
import { h } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import { shellWiresLights } from '../ui/t2.js';
import { download, slug } from '../app/files.js';

/** Fill `el` with the wiring map for the kit on screen. */
export function renderWiring(el, { kit, compiled, turnLightsOn }) {
  if (!el) return;
  if (!compiled.lighting?.enabled || !compiled.lighting.leds.length) {
    const off = !kit.lighting.enabled && (kit.lighting.leds.length || shellWiresLights(kit));
    el.replaceChildren(off
      ? h('div', { class: 'map-head' }, h('p', { class: 'hint' }, 'Lights are off, so no wire holes are cut. Turn them on to see each wire route, hole and lead length here.'),
        h('button', { type: 'button', class: 'mm-btn mm-btn--sm', 'data-action': 'lights-on', onclick: turnLightsOn }, 'Turn lights on'))
      : h('p', { class: 'hint' }, 'Add a light to see its wire route, holes and lead lengths here.'));
    return;
  }
  const rows = ledRows(compiled);
  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'led-table' },
    h('thead', {}, h('tr', {}, ['LED', 'Name', 'Mounted on', 'Colour', 'Wire run', 'Lead needed'].map((t) => h('th', {}, t)))),
    h('tbody', {}, rows.map((r) => h('tr', {},
      h('td', {}, h('span', { class: 'wire', style: `background:${r.wireColor}` }), r.label),
      h('td', {}, r.name || '—'), h('td', {}, r.where), h('td', {}, r.color),
      h('td', { class: 'num' }, `${r.runCm.toFixed(1)} cm`), h('td', { class: 'num' }, h('b', {}, `≥ ${r.leadCm} cm`)))))));
  el.replaceChildren(
    h('div', { class: 'map-head' },
      h('p', { class: 'hint' }, compiled.lighting.leds.some((l) => l.inside) // T2 shells: LEDs the shell places itself (#16)
        ? `Seen from behind the shell, the side you wire on. Dashed lines run inside the shell to the small holes in the back wall; from there run each wire along its line to the ${compiled.lighting.power.kind === 'usb' ? 'USB lead' : 'battery box'}.`
        : `Seen from behind the room, the side you wire on. ${compiled.lighting.holeDiameter.toFixed(1)} mm holes are pre-cut at each LED; run each wire along its line to the ${compiled.lighting.power.kind === 'usb' ? 'USB lead' : 'battery box'}.`),
      h('button', { class: 'mm-btn mm-btn--sm', type: 'button', onclick: () => download(`${slug(kit.name)}-led-map.svg`, ledMapSVG(compiled, { standalone: true }), 'image/svg+xml') }, ic('download'), 'SVG')),
    h('div', { class: 'map-wrap', html: ledMapSVG(compiled) }),
    table);
}
