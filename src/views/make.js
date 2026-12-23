// Make step: the machine and scale, the fit test, the cut sheets, the
// materials and advanced settings, and Download kit (the zip).

import { partCode } from '../codes.js';
import { zipCutFiles, zipFileList } from '../export/bundle.js';
import { kitHandCutFiles } from '../export/handcut.js';
import { kitPrintCutFiles } from '../export/printcut.js';
import { guideHTML } from '../guide.js';
import { compileKit } from '../kit.js';
import { ledMapSVG } from '../ledmap.js';
import { shoppingFile } from '../lighting/shopping.js';
import { calibrate, couponSVG, estimateCutMinutes, fitCoupon, formatMinutes } from '../make.js';
import { MACHINES, SCALES, formatMoney } from '../materials.js';
import { sheetPreviewSVG } from '../svg.js';
import { h } from '../ui/dom.js';
import { checkField, numberField, section, selectField } from '../ui/fields.js';
import { ic } from '../ui/icons.js';
import { allMachinesField, handCutButton, kitCost, machineBedFields, materialLibrary, printCutButton, sheetDownloadButtons, sheetLegend, sheetSettings, updatePrintCutButton } from '../ui/t3.js';
import { toast } from '../ui/toast.js';
import { ROOM_PRESETS, setScale } from '../roomsizes.js';
import { listNames } from '../shells/refit.js';
import { makeZip } from '../zip.js';
import { download, slug } from '../app/files.js';
import { stickerZipFiles, jpegImages } from '../ui/stickers.js';
import { printCard, printCutFiles } from '../ui/prints.js';
import { kitPrintSheetFiles } from '../export/printsheet.js';

/**
 * ctx: getKit and getCompiled (read each time: undo and new kits replace
 * them), changed() and restructured() (recompile and redraw).
 */
export function createMakeView({ getKit, getCompiled, changed, restructured }) {
  function renderCalibration() {
    const boards = getCompiled().usedMats.filter((m) => m.kind === 'board');
    if (!boards.length) return null;
    const cards = boards.map((m) => {
      const c = fitCoupon(m);
      return h('article', { class: 'calib-card', 'data-calibrate': m.id },
        h('header', {},
          h('span', { class: 'sw', style: `background:${m.color}` }),
          h('strong', {}, m.name),
          m.calibrated ? h('span', { class: 'calibrated' }, `Calibrated · ${m.thickness.toFixed(2)} mm`) : h('span', { class: 'uncal' }, 'Not calibrated'),
          h('button', { class: 'mm-btn mm-btn--sm', type: 'button', onclick: () => download(`fit-test-${m.id}.svg`, couponSVG(m, getCompiled().machine), 'image/svg+xml') }, ic('download'), 'Fit test')),
        h('div', { class: 'slots', role: 'group', 'aria-label': `Snug slot for ${m.name}` }, c.slots.map((sl) => h('button', {
          class: 'slot', type: 'button', 'aria-pressed': String(Math.abs(sl.width - m.thickness) < 1e-6 && !!m.calibrated),
          onclick: () => {
            const i = getKit().materials.findIndex((x) => x.id === m.id);
            getKit().materials[i] = calibrate(getKit().materials[i], sl.width);
            restructured();
            toast(`${m.name} set to ${sl.width.toFixed(2)} mm. Every joint now fits that board.`);
          },
        }, h('b', {}, sl.index), ` ${sl.width.toFixed(2)}`))));
    });
    return h('section', { class: 'calib' },
      h('h3', {}, 'Fit test'),
      h('p', { class: 'hint' }, 'Cut the comb, push a scrap of each board into the numbered slots, and pick the first one that holds it snugly without forcing.'),
      h('div', { class: 'calib-grid' }, cards));
  }

  // T3 material library (src/ui/t3.js); rebuilt when the getKit() object is replaced (undo, templates)
  let matLib = null, matsOpen = false, advOpen = false; // keep the Materials and Advanced panels open across Make rebuilds (undo, redo)
  const matSettingsOpen = new Set(); // materials whose machine settings are open, kept when undo rebuilds the library
  function materialsPanel() {
    if (!matLib || matLib.kit !== getKit()) matLib = materialLibrary({ kit: getKit(), machine: () => getCompiled()?.machine, onChange: changed, onRestructure: restructured, open: matSettingsOpen });
    return matLib;
  }

  /** The Scale field: a scale that makes the box too big to cut shrinks the room, which can take pieces out (only Undo brings them back). */
  function scaleField(field) {
    field.className = 'field narrow';
    field.querySelector('select')?.setAttribute('data-lossy', '');
    return field;
  }

  function renderMake(el) {
    if (el.dataset.key !== 'make' || !el.querySelector('.page.make')) {
      el.dataset.key = 'make';
      el.replaceChildren(h('div', { class: 'page make' },
        h('div', { class: 'page-head' },
          h('h2', { tabindex: '-1' }, 'Make'), // focus lands here when a rebuild takes its control away
          h('div', { class: 'mm-meter', id: 'make-meter' }),
          h('span', { class: 'grow' }),
          h('div', { class: 'page-actions' }, handCutButton(() => ({ kit: getKit(), compiled: getCompiled() }), download, ic('download')), // T3
          printCutButton(() => ({ kit: getKit(), compiled: getCompiled() }), download, ic('download')), // T3
          h('button', { id: 'btn-zip', type: 'button', class: 'mm-btn mm-btn--primary', onclick: exportZip }, ic('download'), 'Download kit'))),
        h('div', { class: 'make-setup' },
          selectField('Cutting machine', getKit().machine, Object.entries(MACHINES).map(([k, m]) => [k, m.name]), (v) => { getKit().machine = v; changed(); }),
          scaleField(selectField('Scale', getKit().scale, SCALES.map((sc) => [sc, `1:${sc}`]), (v) => {
            const { removed, kept } = setScale(getKit(), Number(v));
            if (kept || removed.length) toast(`${kept ? `Kept the ${ROOM_PRESETS.find((p) => p.id === kept).name.toLowerCase()} at 1:${v}` : `Brought the room box down to the largest that cuts at 1:${v}`}${removed.length ? `, and took out ${listNames(removed)}: no room for it` : ''}.`);
            changed();
          })),
          allMachinesField(() => getKit(), changed)), // T3: changed() so the toggle is an undo step
        h('div', { id: 'make-calib' }),
        h('section', { class: 'calib' }, h('h3', {}, 'Sheets'), h('div', { id: 'make-legend' }), h('div', { id: 'make-sheets', class: 'sheets-grid' })),
        h('details', { class: 'more', open: advOpen, ontoggle: (e) => { advOpen = e.target.open; } }, h('summary', {}, ic('sliders'), 'Advanced'), h('div', {},
          h('div', { class: 'grid2' },
            numberField('Finger width (0 = auto)', getKit().fingerWidth, (v) => { getKit().fingerWidth = Math.max(0, v); changed(); }, { min: 0, max: 30, step: 0.5, unit: 'mm' }),
            numberField('Glue tab width', getKit().tabWidth, (v) => { getKit().tabWidth = Math.max(1, v); changed(); }, { min: 1, max: 15, step: 0.5, unit: 'mm' })),
          checkField('Draw part numbers with a Cricut pen', getKit().drawLabels, (v) => { getKit().drawLabels = v; changed(); }),
          h('div', { id: 'make-bed' }))),
        h('details', { class: 'more', open: matsOpen, ontoggle: (e) => { matsOpen = e.target.open; } }, h('summary', {}, ic('sheets'), 'Materials'), h('div', { id: 'make-materials' }))));
    }
    const { dims, parts, sheets } = getCompiled();
    const minutes = sheets.reduce((t, s) => t + estimateCutMinutes(s, getCompiled().machine), 0);
    const cost = kitCost(getKit(), getCompiled()); // T3
    el.querySelector('#make-meter').replaceChildren(
      h('div', {}, h('span', {}, 'Model'), h('b', {}, `${dims.W.toFixed(0)} × ${dims.D.toFixed(0)} × ${dims.H.toFixed(0)}`, h('small', {}, ' mm'))),
      h('div', {}, h('span', {}, 'Parts'), h('b', {}, parts.length)),
      h('div', {}, h('span', {}, 'Sheets'), h('b', {}, sheets.length)),
      h('div', {}, h('span', {}, 'Cutting'), h('b', {}, `≈ ${formatMinutes(minutes)}`)),
      h('div', { title: 'Sheets × price per sheet (set prices under Materials)' }, h('span', {}, 'Material'), h('b', {}, formatMoney(cost.total, cost.currency)))); // T3
    const bedSlot = el.querySelector('#make-bed'); // T3 machine bed size / kerf
    if (!bedSlot.firstChild) bedSlot.append(machineBedFields(() => getKit(), changed));
    bedSlot.firstChild.update();
    const lib = materialsPanel(); // T3
    const slot = el.querySelector('#make-materials');
    if (slot.firstChild !== lib) slot.replaceChildren(lib);
    lib.update(getCompiled());
    updatePrintCutButton(el, getKit(), getCompiled()); // T3
    const calib = renderCalibration();
    el.querySelector('#make-calib').replaceChildren(...(calib ? [calib] : []));
    el.querySelector('#make-legend').replaceChildren(sheetLegend(getCompiled().machine, 'Numbers match the assembly guide. Hover a part for details.', getCompiled().nesting)); // T3
    const fileOpts = { drawLabels: getKit().drawLabels, title: (s) => `${getKit().name} – ${s.material.name} ${s.index}`, sheets: getCompiled().sheets };
    el.querySelector('#make-sheets').replaceChildren(printCard({ kit: getKit(), compiled: getCompiled(), changed, download, icon: ic }) || '', ...getCompiled().sheets.map((s) => h('article', { class: 'sheet-card' },
      h('header', {},
        h('b', { class: 'sheet-letter-tag', title: `Sheet ${s.letter}: its parts are ${s.letter}1, ${s.letter}2, …` }, s.letter),
        h('span', { class: 'sw', style: `background:${s.material.color}` }),
        h('strong', {}, `${s.material.name} · ${s.index} of ${s.count}`),
        ...sheetDownloadButtons(s, getCompiled().machine, fileOpts, download)), // T3
      h('div', { html: sheetPreviewSVG(s) }),
      sheetSettings(s, getCompiled().machine), // T3
      h('div', { class: 'meta' }, `${s.w} × ${s.h} mm · ${s.placements.length} part${s.placements.length === 1 ? '' : 's'}: ${s.placements.map((p) => partCode(p.part)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join(' ')}`))));
  }

  // ---------------------------------------------------------------- export
  let zipping = false;
  async function exportZip() {
    if (zipping) return;
    // The sticker pictures load asynchronously: work from a snapshot so an edit
    // made meanwhile can't mix two versions of the kit into one zip.
    const zipKit = structuredClone(getKit()), zipped = getCompiled();
    const btn = document.getElementById('btn-zip');
    zipping = true;
    if (btn) btn.disabled = true;
    try {
      const cut = zipCutFiles(zipKit, zipped, compileKit, { drawLabels: zipKit.drawLabels, title: (s) => `${zipKit.name} – ${s.material.name} ${s.index}`, allMachines: !!zipKit.zipAllMachines }); // T3
      const files = cut.files;
      files.push(...kitHandCutFiles(zipped.sheets, { title: zipKit.name })); // T3
      try { files.push(...kitPrintCutFiles(zipped, zipKit)); } catch (e) { console.warn('print-then-cut skipped:', e); } // T3: never block the kit
      try { files.push(...await stickerZipFiles(zipped, zipKit)); } catch (e) { console.warn('stickers skipped:', e); } // piece builder: never block the kit
      try {
        files.push(...kitPrintSheetFiles(zipKit, zipped, { images: await jpegImages(zipKit.images) }));
        const names = new Set(files.map((f) => f.name));
        files.push(...(await printCutFiles(zipKit, zipped, 'prints/')).filter((f) => !names.has(f.name))); // the sticker pages as PNG too
      } catch (e) { console.warn('print sheet skipped:', e); } // kit printouts: never block the kit
      files.push({ name: 'assembly-guide.html', data: guideHTML(zipKit, zipped) });
      if (zipped.lighting?.enabled && zipped.lighting.leds.length) files.push({ name: 'led-map.svg', data: ledMapSVG(zipped, { standalone: true }) });
      if (shoppingFile(zipped.lighting)) files.push(shoppingFile(zipped.lighting)); // [T5] shopping list
      files.push({ name: 'kit.json', data: JSON.stringify(zipKit, null, 2) });
      files.push({
        name: 'README.txt',
        data: `${zipKit.name}\n\nOpen assembly-guide.html in a browser for the parts list, Design Space steps and assembly instructions.\n${cut.readme}kit.json re-opens this design in mimimaker.\n\n${zipFileList([...files, { name: 'README.txt' }])}`, // T3 file list
      });
      download(`${slug(zipKit.name)}.zip`, makeZip(files), 'application/zip');
    } finally {
      zipping = false;
      if (btn) btn.disabled = false;
    }
  }

  return { renderMake, exportZip };
}
