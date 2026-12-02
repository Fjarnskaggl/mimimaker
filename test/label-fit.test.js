// Part numbers drawn with a pen (or engraved) must stay on their part: a
// number that can't fit inside a thin panel or frame at the smallest size is
// left off instead of running past the outline or into a hole.
import { labelText } from '../src/codes.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { labelAnchor, strokeText } from '../src/labels.js';
import { pointInPolygon } from '../src/geometry.js';
import { sheetCutSVG } from '../src/svg.js';
import { laserGeometry } from '../src/export/laser.js';

function allKits() {
  const kits = ROOM_TYPES.map((rt) => [rt.id, applyRoomType(defaultKit(), rt.id)]);
  for (const f of readdirSync(new URL('../kits/', import.meta.url)).filter((f) => f.endsWith('.kit.json'))) {
    kits.push([f, JSON.parse(readFileSync(new URL(`../kits/${f}`, import.meta.url), 'utf8')).kit]);
  }
  return kits;
}

/** Does segment a–b touch the box [x0, y0, x1, y1]? (sampled finely: an independent check) */
function touchesBox([ax, ay], [bx, by], [x0, y0, x1, y1]) {
  const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.01));
  for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
  }
  return false;
}

/** How a drawn label sits on its part: null when the stroke box is clear of every edge. */
function labelProblem(part, label = part.label) {
  const size = Math.min(label.size, 4);
  const pts = strokeText(labelText(part), label.x, label.y, size).flat(); // the pen draws the part's code (K5), or its number when only that fits
  const pad = 0.15; // half the pen line
  const box = [Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad,
    Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad];
  const [outer, ...holes] = part.polys;
  const c = [label.x, label.y];
  if (!pointInPolygon(c, outer) || holes.some((h) => pointInPolygon(c, h))) return 'centre is off the part';
  for (const poly of part.polys) for (let i = 0; i < poly.length; i++) {
    if (touchesBox(poly[i], poly[(i + 1) % poly.length], box)) return 'crosses an edge';
  }
  return null;
}

const compiled = [];
for (const [name, kit] of allKits()) for (const scale of [24, 12]) compiled.push([`${name} 1:${scale}`, compileKit({ ...kit, scale })]);

test('no drawn part number runs outside its part or into a hole, in every room type and gallery kit at 1:24 and 1:12', () => {
  const bad = [];
  let drawn = 0;
  for (const [name, c] of compiled) for (const p of c.parts) {
    if (p.label.fits === false) continue;
    drawn++;
    const why = labelProblem(p);
    if (why) bad.push(`${name} #${p.id} ${p.name}: ${why}`);
  }
  assert.deepEqual(bad, []);
  assert.ok(drawn > 1500, `${drawn} labels drawn`);
});

test('the labels that are left off really do not fit, and are only a few', () => {
  const off = [], named = [];
  for (const [name, c] of compiled) for (const p of c.parts) {
    if (p.label.fits !== false) continue;
    off.push(`${name} #${p.id}`);
    named.push(`${name} ${p.name}`);
    assert.ok(labelProblem(p), `${name} #${p.id} ${p.name} would fit`);
  }
  // music room 1:24 panels 1–3 and the thin picture frames (see the audit)
  assert.ok(off.includes('music-room 1:24 #56'), off.join(', '));
  // a part too thin for its whole code (K12) gets just its number (12), so
  // fewer are left off than with plain ids: 18 on 2026-12-02 (the living
  // room's thin picture frame now gets a number)
  assert.ok(named.includes('music-room 1:24 Panel 1'), named.join(', '));
  assert.ok(off.length <= 25, off.join(', '));
});

test('labels that fitted are unchanged; one that did not is shrunk to the smallest size or left off', () => {
  let same = 0;
  for (const [name, c] of compiled) for (const p of c.parts) {
    const anchor = { ...labelAnchor(p, labelText(p)), ...(p.label.text ? { text: p.label.text } : {}) };
    if (!labelProblem(p, anchor)) { same++; assert.deepEqual(p.label, anchor, `${name} #${p.id}`); continue; }
    if (p.label.fits === false) { assert.deepEqual(p.label, { ...anchor, fits: false }, `${name} #${p.id}`); continue; }
    assert.deepEqual(p.label, { ...anchor, size: 1.2 }, `${name} #${p.id} shrunk to fit`);
  }
  assert.ok(same > 1500, `${same} labels unchanged`);
});

test('a label that does not fit is not drawn in the Cricut SVG or engraved by the laser', () => {
  const c = compiled.find(([n]) => n === 'music-room 1:24')[1];
  const sheet = c.sheets.find((s) => s.placements.some((pl) => pl.part.id === 56));
  assert.ok(sheet, 'part #56 is on a sheet');
  const svg = sheetCutSVG(sheet, { drawLabels: true });
  assert.ok(!svg.includes('id="label-56"'), 'no pen label for #56');
  assert.ok(svg.includes('id="label-'), 'other parts keep their labels');
  const geo = laserGeometry(sheet);
  assert.ok(!geo.engrave.some((e) => e.id === 56), 'no engraving for #56');
});
