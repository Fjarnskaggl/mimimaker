// Per-machine cut files, settings hints and README text.
//
// Each machine family gets the files its software reads best:
//   cricut     → the Design Space SVG (src/svg.js)
//   silhouette → the same SVG (Silhouette Studio Designer edition and up)
//                plus a plain DXF, which the free Basic edition can open, in
//                the same colours (black cut, magenta score, blue pen)
//   laser      → kerf-compensated laser SVG + DXF (src/export/laser.js)

import { sheetCutSVG, sheetFileName, LAYER_COLORS } from '../svg.js';
import { laserSheetSVG, laserSheetDXF, laserFileName, LASER_COLORS, DEFAULT_KERF } from './laser.js';
import { estimateCutMinutes, formatMinutes } from '../make.js';
import { machineSettings } from '../materials.js';

export function machineFamily(machine) {
  return machine?.family || 'cricut';
}

const SVG = 'image/svg+xml', DXF = 'application/dxf';
const titleOf = (title, sheet) => (typeof title === 'function' ? title(sheet) : title || '');

/**
 * Silhouette DXF layers, in the colours the README and guide name (and the
 * SVG uses): black = Cut, magenta = Score/Sketch, blue = pen (part numbers).
 * ACI 7 shows black on Silhouette Studio's white mat.
 */
export const SILHOUETTE_DXF_LAYERS = { cut: ['CUT', 7], score: ['SCORE', 6], engrave: ['DRAW', 5] };

/**
 * Files for one sheet: [{ name, data, type, label }]. Pass the kit's `sheets`
 * so materials whose names slug the same still get their own file names.
 */
export function sheetFiles(sheet, machine, { drawLabels = false, title = '', sheets = [] } = {}) {
  const t = titleOf(title, sheet);
  const family = machineFamily(machine);
  if (family === 'laser') {
    const kerf = machineSettings(sheet.material, machine).kerf ?? DEFAULT_KERF;
    return [
      { name: laserFileName(sheet, 'svg', sheets), data: laserSheetSVG(sheet, { kerf, engraveLabels: true, title: t }), type: SVG, label: 'SVG' },
      { name: laserFileName(sheet, 'dxf', sheets), data: laserSheetDXF(sheet, { kerf, engraveLabels: true }), type: DXF, label: 'DXF' },
    ];
  }
  const name = sheetFileName(sheet, sheets);
  const files = [{ name, data: sheetCutSVG(sheet, { drawLabels, title: t }), type: SVG, label: 'SVG' }];
  if (family === 'silhouette') {
    files.push({ name: name.replace(/\.svg$/, '.dxf'), data: laserSheetDXF(sheet, { kerf: 0, engraveLabels: drawLabels, layers: SILHOUETTE_DXF_LAYERS }), type: DXF, label: 'DXF' });
  }
  return files;
}

/** Every sheet's files for the kit zip, under cut-files/. */
export function kitCutFiles(sheets, machine, opts = {}) {
  return sheets.flatMap((s) => sheetFiles(s, machine, { ...opts, sheets }).map((f) => ({ ...f, name: `cut-files/${f.name}` })));
}

/** One-line machine settings for a sheet card. */
export function machineSettingsLine(sheet, machine) {
  const s = machineSettings(sheet.material, machine);
  const time = `≈ ${formatMinutes(estimateCutMinutes(sheet, machine))}`;
  const passes = (n) => `${n} pass${n === 1 ? '' : 'es'}`;
  if (s.family === 'laser') {
    return `${time} · ${s.power}% power, ${s.speed} mm/s, ${passes(s.passes)} · kerf ${s.kerf} mm compensated · red = cut, blue = score, black = engrave · test on a scrap first`;
  }
  if (s.family === 'silhouette') {
    return `${time} · Silhouette Studio: ${s.blade}, speed ${s.speed}${s.passes > 1 ? `, ${passes(s.passes)}` : ''}`;
  }
  return `${time} · Design Space: ${s.setting}${sheet.material.tool === 'knife' ? ` · ${passes(s.passes)}` : ''}`;
}

/** Colour legend for the sheets view: [{ label, color, dashed }]. */
export function layerLegend(machine) {
  if (machineFamily(machine) === 'laser') {
    return [
      { label: 'Cut', color: LASER_COLORS.cut },
      { label: 'Score / fold', color: LASER_COLORS.score, dashed: true },
      { label: 'Engrave', color: LASER_COLORS.engrave },
    ];
  }
  return [
    { label: 'Cut', color: LAYER_COLORS.cut },
    { label: 'Score / fold', color: LAYER_COLORS.score, dashed: true },
  ];
}

/** How to use the cut-files/ folder, for README.txt in the zip. */
export function machineReadme(machine) {
  const family = machineFamily(machine);
  if (family === 'laser') {
    return `Cut files are for a laser cutter (${machine.name}). Each sheet comes as an SVG and a DXF in millimetres.\n`
      + `Colours/layers: red (CUT) = cut through, blue (SCORE) = light score for folds, black (ENGRAVE) = part numbers.\n`
      + `Cut paths are already kerf-compensated (${machine.kerf ?? DEFAULT_KERF} mm unless a material sets its own; see each sheet's settings), so do not add an offset in your laser software.\n`
      + `Import at 100% scale and run a test cut on a scrap to set power and speed.\n`;
  }
  if (family === 'silhouette') {
    return `Cut files are for a ${machine.name}. Each sheet comes as an SVG and a DXF in millimetres.\n`
      + `Silhouette Studio Basic edition: open the DXF. Designer edition and up: open the SVG. Both use the same colours.\n`
      + `Open at its original size, then set black lines to Cut, magenta lines to Score/Sketch and blue lines (part numbers, if you turned them on) to Sketch with a pen.\n`;
  }
  return 'Upload each SVG in cut-files/ to Cricut Design Space at its original size.\n'
    + 'Black = Cut, magenta = Score, blue = Pen. Select all and Attach so score and pen lines stay on their parts.\n';
}
