// Audit 2 export fixes: the Silhouette DXF's layer colours, unique zip entry
// names per material, and packMaxRects with nothing to pack. Written before
// the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { MACHINES } from '../src/materials.js';
import { packMaxRects } from '../src/nest.js';
import { sheetFileName } from '../src/svg.js';
import { laserSheetDXF, laserFileName } from '../src/export/laser.js';
import { sheetFiles, kitCutFiles, machineReadme } from '../src/export/machines.js';
import { zipCutFiles } from '../src/export/bundle.js';
import { printSheets, printSheetFileName, kitPrintCutFiles } from '../src/export/printcut.js';
import { kitHandCutFiles } from '../src/export/handcut.js';
import { makeZip } from '../src/zip.js';
import { guideHTML } from '../src/guide.js';
import { shippedKits, zipEntries } from './export-names.helper.js';

// ------------------------------------------------------------ DXF layers
/** The DXF LAYER table as { name: ACI colour }, and the layers entities use. */
function dxfLayers(dxf) {
  const lines = dxf.split('\n');
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i].trim(), lines[i + 1].trim()]);
  const table = {}, used = new Set();
  let inTable = false, inEntities = false, name = null;
  for (const [code, value] of pairs) {
    if (code === '2' && value === 'LAYER') inTable = true;
    if (code === '0' && value === 'ENDTAB') inTable = false;
    if (code === '2' && value === 'ENTITIES') inEntities = true;
    if (inTable && code === '2' && value !== 'LAYER') name = value;
    if (inTable && code === '62' && name) table[name] = Number(value);
    if (inEntities && code === '8') used.add(value);
  }
  return { table, used };
}

const ACI = { red: 1, blue: 5, magenta: 6, black: 7 };

test('the Silhouette DXF uses the README colours: black cut, magenta score, blue pen', () => {
  const kit = { ...defaultKit(), machine: 'cameo', drawLabels: true };
  const r = compileKit(kit);
  const s = r.sheets.find((x) => x.placements.some((pl) => pl.part.scores.length)) || r.sheets[0];
  const dxf = sheetFiles(s, r.machine, { drawLabels: true, title: 'T' }).find((f) => f.label === 'DXF').data;
  const { table, used } = dxfLayers(dxf);
  assert.equal(table.CUT, ACI.black, 'cut lines are black');
  assert.equal(table.SCORE, ACI.magenta, 'score lines are magenta');
  const pen = Object.keys(table).find((n) => n !== 'CUT' && n !== 'SCORE');
  assert.ok(pen, 'a pen layer');
  assert.equal(table[pen], ACI.blue, 'pen lines (part numbers) are blue');
  for (const layer of used) assert.ok(layer in table, `${layer} is in the layer table`);
  assert.ok(used.has('CUT') && used.has(pen), 'cut and pen lines are drawn');
  // no laser layer colours sneak in
  assert.ok(!Object.values(table).includes(ACI.red), 'no red layer');

  // what the README and guide tell the user matches
  const readme = machineReadme(MACHINES.cameo);
  assert.match(readme, /black[^.]*Cut/i);
  assert.match(readme, /magenta[^.]*Score/i);
  assert.match(readme, /blue[^.]*(pen|Sketch)/i);
  const guide = guideHTML(kit, r);
  assert.match(guide, /black<\/span> = Cut/);
  assert.match(guide, /magenta<\/span> = Score/);
  assert.match(guide, /blue<\/span> = Sketch/);
});

test('the Silhouette DXF has no kerf, and the laser DXF keeps its layers', () => {
  const r = compileKit({ ...defaultKit(), machine: 'cameo' });
  const s = r.sheets[0];
  const dxf = sheetFiles(s, r.machine, { drawLabels: false, title: 'T' })[1].data;
  // same geometry as a kerf-0 laser file, only the layer table differs
  const strip = (d) => d.split('SECTION\n2\nENTITIES')[1];
  assert.equal(strip(dxf), strip(laserSheetDXF(s, { kerf: 0, engraveLabels: false })));

  const laser = compileKit({ ...defaultKit(), machine: 'laser' });
  const { table } = dxfLayers(laserSheetDXF(laser.sheets[0], { kerf: 0.1, engraveLabels: true }));
  assert.deepEqual(table, { CUT: ACI.red, SCORE: ACI.blue, ENGRAVE: ACI.black });
  assert.match(machineReadme(MACHINES.laser), /red \(CUT\)[^]*blue \(SCORE\)[^]*black \(ENGRAVE\)/);
});

// ------------------------------------------------------------ zip names
/** The default kit with four materials renamed so their old slugs collide. */
function clashingKit(machine) {
  const kit = { ...defaultKit(), machine, drawLabels: true };
  const used = compileKit(kit).usedMats.map((m) => m.id);
  const rename = { [used[0]]: 'Обои', [used[1]]: 'Пол', [used[2]]: 'Board 1.5', [used[3]]: 'Board 1,5' };
  kit.materials = kit.materials.map((m) => (rename[m.id] ? { ...m, name: rename[m.id] } : m));
  return kit;
}

/** Extract a zip's entries the way unzip does: later entries overwrite earlier ones. */
function extract(zip) {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const files = new Map();
  let at = 0;
  while (dv.getUint32(at, true) === 0x04034b50) {
    const size = dv.getUint32(at + 18, true), nameLen = dv.getUint16(at + 26, true), extra = dv.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 30, at + 30 + nameLen));
    files.set(name, size);
    at += 30 + nameLen + extra + size;
  }
  return files;
}

const FAMILY_MACHINES = { cricut: 'maker', silhouette: 'cameo', laser: 'laser' };

for (const [family, machine] of Object.entries(FAMILY_MACHINES)) {
  test(`${family}: materials whose names slug the same get their own zip entries`, () => {
    const kit = clashingKit(machine);
    const compiled = compileKit(kit);
    const sheets = compiled.sheets;
    const files = [
      ...kitCutFiles(sheets, compiled.machine, { drawLabels: true, title: 'T' }),
      ...kitHandCutFiles(sheets, { title: 'T' }),
      ...kitPrintCutFiles(compiled, kit),
    ];
    const names = files.map((f) => f.name);
    assert.equal(new Set(names).size, names.length, `duplicate entries: ${names.filter((n, i) => names.indexOf(n) !== i)}`);
    const perSheet = sheetFiles(sheets[0], compiled.machine, { drawLabels: true }).length;
    assert.equal(names.filter((n) => n.startsWith('cut-files/')).length, sheets.length * perSheet, 'a file per sheet');
    // unzipping keeps one file per entry
    assert.equal(extract(makeZip(files)).size, files.length);

    // the per-sheet name, given the kit's sheets, matches the zip entry
    for (const s of sheets) {
      const own = sheetFiles(s, compiled.machine, { drawLabels: true, sheets }).map((f) => `cut-files/${f.name}`);
      for (const n of own) assert.ok(names.includes(n), `${n} is in the zip`);
    }
    // no empty slug like "sheet--1.svg"
    for (const n of names) assert.doesNotMatch(n, /\/(sheet|laser|print-sheet)--/);

    // every machine at once
    const all = zipCutFiles(kit, compiled, compileKit, { drawLabels: true, title: 'T', allMachines: true }).files.map((f) => f.name);
    assert.equal(new Set(all).size, all.length, 'all-machines zip has unique names');
  });
}

test('the guide names the same files as the zip for clashing materials', () => {
  for (const machine of ['maker', 'laser']) {
    const kit = clashingKit(machine);
    const compiled = compileKit(kit);
    const names = kitCutFiles(compiled.sheets, compiled.machine, { drawLabels: true }).map((f) => f.name.replace('cut-files/', ''));
    const html = guideHTML(kit, compiled);
    for (const n of names.filter((x) => x.endsWith('.svg'))) assert.ok(html.includes(n), `guide mentions ${n}`);
  }
});

test('print-then-cut sheet names are unique for clashing materials', () => {
  const mk = (id, name, index = 1) => ({ material: { id, name }, index, placements: [] });
  const sheets = [mk('a', 'Обои'), mk('b', 'Пол'), mk('c', 'Board 1.5'), mk('d', 'Board 1,5'), mk('d', 'Board 1,5', 2)];
  const names = sheets.map((s) => printSheetFileName(s, sheets));
  assert.equal(new Set(names).size, names.length, names.join(' '));
  assert.equal(names[2], 'print-sheet-board-1-5-1.svg', 'the first keeps its plain name');
  for (const n of names) assert.doesNotMatch(n, /print-sheet--/);
  // same rule for the cut files
  const cut = sheets.map((s) => sheetFileName(s, sheets));
  const laser = sheets.map((s) => laserFileName(s, 'svg', sheets));
  assert.equal(new Set(cut).size, cut.length, cut.join(' '));
  assert.equal(new Set(laser).size, laser.length, laser.join(' '));
  // a lone non-Latin name falls back to its material id, not an empty slug
  assert.equal(sheetFileName(mk('custom-2', 'Пол')), 'sheet-custom-2-1.svg');
  assert.equal(laserFileName(mk('custom-2', 'Пол'), 'dxf'), 'laser-custom-2-1.dxf');
});

test('the zip builder refuses two entries with the same name', () => {
  assert.throws(() => makeZip([{ name: 'a/b.svg', data: '1' }, { name: 'a/b.svg', data: '2' }]), /a\/b\.svg/);
  assert.doesNotThrow(() => makeZip([{ name: 'a/b.svg', data: '1' }, { name: 'a/c.svg', data: '2' }]));
});

// Today's names, as the code built them before this change.
const oldSlug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

test('shipped kits keep their exact file names on every machine', () => {
  for (const [label, kit] of shippedKits()) {
    const compiled = compileKit(kit);
    const entries = zipEntries(kit, compiled);
    const names = entries.map((f) => f.name);
    assert.equal(new Set(names).size, names.length, `${label}: unique entries`);
    for (const id of Object.keys(MACHINES)) {
      const c = compileKit({ ...kit, machine: id });
      const laser = MACHINES[id].family === 'laser';
      for (const s of c.sheets) {
        const base = laser ? `laser-${oldSlug(s.material.name)}-${s.index}` : `sheet-${oldSlug(s.material.name)}-${s.index}`;
        assert.ok(names.includes(`cut-files/${id}/${base}.svg`), `${label} ${id}: ${base}.svg`);
      }
    }
    const { sheets } = printSheets(compiled, kit);
    for (const s of sheets) {
      const n = `print-then-cut/print-sheet-${oldSlug(s.material.name) || 'sheet'}-${s.index}.svg`;
      assert.ok(names.includes(n), `${label}: ${n}`);
    }
  }
});

// ------------------------------------------------------------ packMaxRects
test('packMaxRects with nothing that fits returns no sheets', () => {
  assert.deepEqual(packMaxRects([], 100, 100), { sheets: [], oversize: [] });
  const big = [{ id: 1, w: 500, h: 500 }, { id: 2, w: 300, h: 20 }];
  const r = packMaxRects(big, 100, 100);
  assert.deepEqual(r.sheets, []);
  assert.deepEqual(r.oversize.map((p) => p.id), [1, 2]);
});
