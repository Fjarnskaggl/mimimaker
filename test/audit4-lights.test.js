// How lights and glass look (audit 4): a shell's light glows never poke
// through its shelves, floors, facades or roof; ceiling lights show in
// Realistic 3D; a lamp's light sits in the lamp, not on the floor under it;
// wall lights have a small card shade (cut, and drawn) instead of a bare
// glow; a greenhouse's panes are see-through in both views.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { renderScene } from '../src/preview3d.js';
import * as webgl from '../src/render/webgl.js';
import { cleanLighting } from '../src/lighting.js';
import { normalizeKit } from '../src/app/kitio.js';
import { ROOM_TYPES, expandKit } from '../src/templates.js';

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const centre = (ring) => ring.reduce((s, p) => s.map((v, i) => v + p[i] / ring.length), [0, 0, 0]);

function pip([x, y], ring) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

/** Every solid face as a prism (the face, `thickness` back along −n), with an inside test. */
function solidsOf(c) {
  const out = [];
  c.faces3d.forEach((f, idx) => {
    if (f.glow || !(f.thickness > 0.01)) return;
    const n = unit(f.n), o = f.polys[0][0];
    let U = null;
    for (const q of f.polys[0]) { const d = sub(q, o); const dd = sub(d, n.map((v) => v * dot(d, n))); if (Math.hypot(...dd) > 1e-6) { U = unit(dd); break; } }
    if (!U) return;
    const V = cross(n, U);
    const rings = f.polys.map((r) => r.map((q) => { const d = sub(q, o); return [dot(d, U), dot(d, V)]; }));
    out.push({
      idx, f,
      inside(p, eps = 0.05) {
        const d = sub(p, o), w = dot(d, n);
        if (w > -eps || w < -f.thickness + eps) return false;
        const q = [dot(d, U), dot(d, V)];
        return pip(q, rings[0]) && !rings.slice(1).some((h) => pip(q, h));
      },
    });
  });
  return out;
}

/** Points across a glow disc: its centre and rings at 35, 70 and 100 % of its radius. */
function discPoints(f) {
  const ring = f.polys[0], c = centre(ring);
  const pts = [c];
  for (const p of ring) for (const k of [0.35, 0.7, 1]) pts.push(c.map((v, i) => v + (p[i] - v) * k));
  return pts;
}

const shellKit = (type, gap, scale) => {
  const k = defaultKit();
  k.scale = scale; k.items = []; k.openings = [];
  k.lighting = { ...k.lighting, leds: [] }; // the room's own lights are placed for the room, not this shell
  k.shell = { type, gap, clearance: 2, params: {} };
  return k;
};
const GAPS = [[{ w: 60, h: 150, d: 120 }, 24], [{ w: 90, h: 230, d: 180 }, 24], [{ w: 160, h: 320, d: 260 }, 24], [{ w: 90, h: 230, d: 180 }, 12]];

test('no shell light glow crosses a solid part of its shell, at any size or scale', () => {
  for (const type of ['nook', 'alley', 'bookshop', 'staircase', 'greenhouse', 'twostorey']) {
    for (const [gap, scale] of GAPS) {
      const c = compileKit(shellKit(type, gap, scale));
      const glows = c.faces3d.filter((f) => f.glow);
      if (type !== 'nook') assert.ok(glows.length, `${type} has lights`);
      const solids = solidsOf(c);
      for (const g of glows) {
        for (const p of discPoints(g)) {
          const hit = solids.find((s) => s.inside(p));
          const name = hit && c.parts.find((q) => q.id === hit.f.part)?.name;
          assert.ok(!hit, `${type} ${gap.w}×${gap.h}×${gap.d} 1:${scale}: the glow at ${centre(g.polys[0]).map((v) => v.toFixed(1))} pokes into ${name || `face ${hit?.idx}`}`);
        }
      }
    }
  }
});

test('an alley\'s glows sit in their cavity and face the street, so they show only through lit windows', () => {
  const c = compileKit(shellKit('alley', { w: 90, h: 230, d: 180 }, 24));
  const halos = c.faces3d.filter((f) => f.glow && f.opacity < 1);
  const lights = c.shell.lights;
  assert.ok(lights.some((l) => l.side === 'left') && lights.some((l) => l.side === 'right'));
  assert.equal(halos.length, lights.length);
  lights.forEach((l, i) => {
    const p = centre(halos[i].polys[0]), n = unit(halos[i].n);
    assert.ok(Math.hypot(...sub(p, l.p)) < 0.5, 'drawn where the LED is');
    const want = l.side === 'left' ? [1, 0, 0] : l.side === 'right' ? [-1, 0, 0] : [0, -1, 0];
    assert.ok(dot(n, want) > 0.99, `the ${l.side} cavity's glow faces the street (n ${n})`);
  });
});

test('ceiling glows are drawn from both sides, so a light facing down shows from above', () => {
  const THREE = { FrontSide: 0, BackSide: 1, DoubleSide: 2 };
  for (const opacity of [0.28, 1]) {
    const p = webgl.glowMaterialParams({ color: '#ffcc88', opacity, n: [0, 0, -1] }, THREE);
    assert.equal(p.side, THREE.DoubleSide);
    assert.equal(p.color, '#ffcc88');
    assert.equal(p.transparent, opacity < 1);
  }
});

const galleryKit = (name) => JSON.parse(readFileSync(new URL(`../kits/${name}.kit.json`, import.meta.url), 'utf8')).kit;
const roomType = (id) => expandKit(ROOM_TYPES.find((r) => r.id === id).kit);
const kitWith = (k) => ({ ...defaultKit(), ...k });
const ledIndex = (kit, name) => kit.lighting.leds.findIndex((l) => l.name === name);
const halo = (c, i) => c.faces3d.find((f) => f.glow && f.led === i && f.opacity < 1);
function itemBox(c, item) {
  const pts = c.faces3d.filter((f) => f.item === item && !f.glow).flatMap((f) => f.polys.flat());
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])));
  return { lo, hi };
}

test('a floor lamp\'s light glows in its shade, not on the floor at its foot', () => {
  for (const [kit, label] of [[galleryKit('reading-nook'), 'reading nook kit'], [galleryKit('living-room'), 'living room kit'],
    [kitWith(roomType('reading-nook')), 'reading nook room type'], [kitWith(roomType('living-room')), 'living room room type']]) {
    const li = ledIndex(kit, 'Floor lamp');
    const item = kit.items.findIndex((it) => it.type === 'floorlamp');
    assert.ok(li >= 0 && item >= 0, label);
    const c = compileKit(kitWith(kit));
    const g = halo(c, li);
    assert.ok(g, `${label}: the lamp glows`);
    const p = centre(g.polys[0]);
    const { lo, hi } = itemBox(c, item);
    assert.ok(p[0] > lo[0] && p[0] < hi[0] && p[1] > lo[1] && p[1] < hi[1], `${label}: over the lamp`);
    assert.ok(p[2] > lo[2] + (hi[2] - lo[2]) * 0.75 && p[2] < hi[2], `${label}: up in the shade (z ${p[2].toFixed(1)} of ${hi[2].toFixed(1)})`);
    // the LED still goes in through the floor at the lamp's foot, and its lead reaches up the stem
    const led = c.lighting.leds.find((l) => l.src === li);
    assert.equal(led.face, 'bottom');
    const flat = compileKit(kitWith({ ...kit, lighting: { ...kit.lighting, leds: kit.lighting.leds.map((l, i) => (i === li ? { ...l, height: 0 } : l)) } }));
    const low = flat.lighting.leds.find((l) => l.src === li);
    assert.ok(led.length > low.length + (p[2] - 10) * 0.9, `${label}: the lead runs up the stem`);
    assert.deepEqual(led.p, low.p, `${label}: same hole`);
  }
});

test('the music room\'s table lamp glows on the lamp table, in a card shade', () => {
  for (const [kit, label] of [[galleryKit('music-room'), 'kit'], [kitWith(roomType('music-room')), 'room type']]) {
    const li = ledIndex(kit, 'Table lamp');
    const item = kit.items.findIndex((it) => it.type === 'lamptable');
    const c = compileKit(kitWith(kit));
    const p = centre(halo(c, li).polys[0]);
    const { lo, hi } = itemBox(c, item);
    assert.ok(p[0] > lo[0] && p[0] < hi[0] && p[1] > lo[1] && p[1] < hi[1], `${label}: over the table`);
    assert.ok(p[2] > hi[2], `${label}: above the table top`);
    const shade = c.parts.find((q) => q.group === 'Lighting' && /shade/i.test(q.name) && q.name.startsWith(`L${li + 1} `));
    assert.ok(shade, `${label}: the shade is cut`);
    const faces = c.faces3d.filter((f) => f.part === shade.id && !f.glow);
    assert.ok(faces.length >= 4, `${label}: and drawn`);
    const z = faces.flatMap((f) => f.polys.flat().map((q) => q[2]));
    assert.ok(Math.abs(Math.min(...z) - hi[2]) < 1.5, `${label}: standing on the table top`);
  }
});

test('wall lights in the gallery have a card shade round the bulb, cut and drawn', () => {
  const cases = [['reading-nook', 'Wall sconce'], ['bedroom', 'Left reading light'], ['bedroom', 'Right reading light'], ['library', 'Desk lamp'], ['studio', 'Desk lamp']];
  for (const [file, name] of cases) {
    for (const [kit, label] of [[galleryKit(file), `${file} kit`], [kitWith(roomType(file)), `${file} room type`]]) {
      const li = ledIndex(kit, name);
      assert.ok(li >= 0, `${label}: ${name}`);
      const c = compileKit(kitWith(kit));
      const shade = c.parts.find((q) => q.group === 'Lighting' && /shade/i.test(q.name) && q.name.startsWith(`L${li + 1} `));
      assert.ok(shade, `${label}: ${name} has a cut shade`);
      assert.equal(kitWith(kit).materials.find((m) => m.id === shade.material).kind, 'card', `${label}: cut from card`);
      const p = centre(halo(c, li).polys[0]);
      const faces = c.faces3d.filter((f) => f.part === shade.id && !f.glow);
      assert.ok(faces.length >= 4, `${label}: ${name}'s shade is drawn`);
      const near = Math.min(...faces.flatMap((f) => f.polys.flat().map((q) => Math.hypot(...sub(q, p)))));
      assert.ok(near < 12, `${label}: ${name}'s shade is round the bulb`);
    }
  }
  // fairy lights and lights tucked under a cabinet or shelf stay bare
  const studio = galleryKit('studio');
  const c = compileKit(kitWith(studio));
  const fairy = ledIndex(studio, 'Fairy lights');
  assert.ok(!c.parts.some((q) => q.name.startsWith(`L${fairy + 1} `) && /shade/i.test(q.name)));
});

test('a new light\'s height and shade are cleaned like any other value from a file or a link', () => {
  const { lighting, problems } = cleanLighting({
    leds: [
      { mount: 'floor', x: 10, y: 10, height: 'tall', shade: 'yes' },
      { mount: 'floor', x: 10, y: 10, height: -40, shade: true },
      { mount: 'floor', x: 10, y: 10, height: 120 },
      { mount: 'wall', wall: 'back', pos: 10, elev: 10, shade: false },
    ],
  });
  assert.ok(!('height' in lighting.leds[0]), 'not a number: dropped');
  assert.ok(!('shade' in lighting.leds[0]), 'not true or false: dropped');
  assert.ok(problems.some((p) => p.includes('leds[0].height')));
  assert.ok(problems.some((p) => p.includes('leds[0].shade')));
  assert.ok(lighting.leds[1].height >= 0, 'held to its range');
  assert.equal(lighting.leds[1].shade, true);
  assert.equal(lighting.leds[2].height, 120);
  assert.equal(lighting.leds[3].shade, false);
  // an old kit with neither still loads and compiles as before: no shades, lights where they were
  const old = normalizeKit({ ...galleryKit('cafe'), lighting: { enabled: true, leds: [{ mount: 'floor', x: 50, y: 50 }, { mount: 'wall', wall: 'back', pos: 50, elev: 100 }] } });
  const c = compileKit(old);
  assert.ok(!c.parts.some((q) => /shade/i.test(q.name)));
  const g = halo(c, 0);
  assert.ok(centre(g.polys[0])[2] < 5, 'a floor light with no height sits on the floor');
});

test('a greenhouse\'s glazing is see-through in the 3D faces and in the Sketch view', () => {
  const c = compileKit(shellKit('greenhouse', { w: 90, h: 230, d: 180 }, 24));
  const glazing = new Set(c.parts.filter((q) => q.group === 'Glazing').map((q) => q.id));
  assert.ok(glazing.size, 'has panes');
  const panes = c.faces3d.filter((f) => glazing.has(f.part));
  assert.equal(panes.length, glazing.size, 'each pane is drawn and knows its part');
  for (const f of panes) assert.ok(f.opacity <= 0.35, `pane opacity ${f.opacity}`);
  for (const f of c.faces3d.filter((q) => !q.glow && !glazing.has(q.part) && q.layer === 0)) assert.equal(f.opacity, 1, 'the rest of the shell stays solid');
  // from the front, above: the front-facing panes are drawn see-through
  const svg = renderScene(c.faces3d, { yaw: -30, pitch: 60 });
  const glassy = [...svg.matchAll(/fill-opacity="([\d.]+)"/g)].map((m) => +m[1]).filter((o) => o > 0.15 && o <= 0.35);
  assert.ok(glassy.length >= 2, `see-through panes in the sketch (${glassy.length})`);
});
