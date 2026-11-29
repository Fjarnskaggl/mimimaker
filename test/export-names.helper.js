// Every zip entry name the shipped kits produce: the default kit, each room
// type and each community kit, with the cut files for every machine, the
// hand-cut PDFs and print-then-cut. Used to pin today's names.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { zipCutFiles } from '../src/export/bundle.js';
import { kitHandCutFiles } from '../src/export/handcut.js';
import { kitPrintCutFiles } from '../src/export/printcut.js';

const KITS_DIR = new URL('../kits/', import.meta.url).pathname;

export function shippedKits() {
  const kits = [['default', defaultKit()]];
  for (const r of ROOM_TYPES) kits.push([`room:${r.id}`, applyRoomType(defaultKit(), r.id)]);
  for (const f of readdirSync(KITS_DIR).filter((n) => n.endsWith('.kit.json')).sort()) {
    kits.push([`kits/${f}`, JSON.parse(readFileSync(join(KITS_DIR, f), 'utf8')).kit]);
  }
  return kits;
}

/** The kit zip's cut, hand-cut and print-then-cut entries. */
export function zipEntries(kit, compiled = compileKit(kit)) {
  const cut = zipCutFiles(kit, compiled, compileKit, { drawLabels: !!kit.drawLabels, title: 'T', allMachines: true });
  return [
    ...cut.files,
    ...kitHandCutFiles(compiled.sheets, { title: 'T' }),
    ...kitPrintCutFiles(compiled, kit),
  ];
}

export const zipNames = (kit, compiled) => zipEntries(kit, compiled).map((f) => f.name);
