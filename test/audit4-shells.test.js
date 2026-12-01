// Visual review of the book-nook shells and room box (audit 4): stairs with
// real-world steps, a nook that brings the room's contents inside it, an
// alley backdrop without slits and with a skyline that reads, wire notches
// with clearance, a papered gable under a roof that overhangs, furniture
// that keeps out of walls, doorways and each other, and trim that shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildShell } from '../src/shells/index.js';
import { defaultKit } from '../src/catalog.js';
import { compileKit, kitInputProblems } from '../src/kit.js';
import { DEFAULT_MATERIALS } from '../src/materials.js';
import { setShellType, syncShellRoom, takeShellRefit } from '../src/ui/t2.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';
import { placementProblems } from './placement.helper.js';

const GAPS = [{ w: 60, h: 150, d: 120 }, { w: 90, h: 230, d: 180 }, { w: 160, h: 320, d: 260 }, { w: 200, h: 400, d: 300 }];

// ------------------------------------------------------------------ stairs
test('staircase steps rise like real ones at the kit scale, at every shelf gap', () => {
  for (const scale of [12, 24]) {
    for (const gap of GAPS) {
      const sh = buildShell({ type: 'staircase', gap, clearance: 2, params: {} }, { t: 2, scale });
      const { rise, going, steps } = sh.staircase;
      const cm = (mm) => (mm * scale) / 10;
      const what = `1:${scale} ${JSON.stringify(gap)}: ${steps} steps of ${cm(rise).toFixed(1)} cm`;
      assert.ok(cm(rise) >= 13 && cm(rise) <= 22, what);
      assert.ok(rise / going >= 0.5 && rise / going <= 1, `${what}, pitch ${(rise / going).toFixed(2)}`);
      // the stair still fits between the open front and a landing deep enough to stand on
      assert.ok(sh.staircase.landing.depth >= 25, `${what}: landing ${sh.staircase.landing.depth.toFixed(1)} mm`);
    }
  }
});

test('a staircase kit at 1:12 has fewer, taller steps than at 1:24', () => {
  const risers = (scale) => {
    const k = defaultKit();
    k.scale = scale;
    k.shell = { type: 'staircase', gap: { w: 90, h: 230, d: 180 }, clearance: 2, params: {} };
    return compileKit(k).parts.filter((p) => /riser/i.test(p.name)).length;
  };
  assert.ok(risers(24) >= 10, `1:24 gets ${risers(24)} risers`);
  assert.ok(risers(12) < risers(24) && risers(12) >= 5, `1:12 gets ${risers(12)} risers`);
});

// -------------------------------------------------------- nook brings it in
const OUTSIDE = /sticks out|outside the room|doesn't fit inside the wall|hangs off|off the (back|left|right) wall/;
const outside = (kit) => compileKit(structuredClone(kit)).warnings.map((w) => w.msg).filter((m) => OUTSIDE.test(m));

test('switching on the book nook brings furniture, openings and lights inside it', () => {
  for (const scale of [24, 12]) {
    const kit = defaultKit();
    kit.scale = scale;
    const n = kit.items.length + kit.openings.length;
    assert.deepEqual(outside(kit), [], 'the default room is fine to begin with');
    setShellType(kit, 'nook');
    const report = takeShellRefit();
    assert.deepEqual(outside(kit), [], `1:${scale}`);
    assert.equal(kit.items.length + kit.openings.length + report.removed.length, n, 'everything is kept or reported');
    assert.ok(kit.items.length >= 3, `1:${scale}: most of the furniture stays (${kit.items.length})`);
    assert.ok(kit.openings.length >= 1, `1:${scale}: a window or door stays`);
    if (scale === 12) assert.ok(report.message, 'what was taken out is said');
    // a narrower gap: still inside
    kit.shell.gap.w = 70;
    syncShellRoom(kit);
    takeShellRefit();
    assert.deepEqual(outside(kit), [], `1:${scale} narrower gap`);
    // and off again: back in the room's own size, still inside
    setShellType(kit, '');
    takeShellRefit();
    assert.equal(kit.room.width, defaultKit().room.width);
    assert.deepEqual(outside(kit), [], `1:${scale} shell off`);
  }
});

test('nothing is moved when the room keeps its size', () => {
  const kit = defaultKit();
  setShellType(kit, 'nook');
  takeShellRefit();
  const before = JSON.stringify(kit);
  syncShellRoom(kit);
  assert.equal(takeShellRefit().moved, 0);
  assert.equal(JSON.stringify(kit), before);
});

// ------------------------------------------------------------------- alley
const alley = (params = {}, gap = { w: 90, h: 230, d: 180 }) => buildShell({ type: 'alley', gap, clearance: 2, params }, { t: 2, materials: DEFAULT_MATERIALS });
const xs = (part) => part.polys[0].map(([u]) => part.plane.o[0] + part.plane.U[0] * u);

test('the alley backdrop reaches the base facade on both sides: no slit for light', () => {
  for (const layers of [1, 2, 3, 4]) {
    const sh = alley({ layers });
    const { W } = sh.dims, t = 2, c = sh.alley.cavity;
    const back = sh.parts.find((p) => p.key === 'backdrop');
    const base = t + c + t; // the base facade's street face
    assert.ok(Math.abs(Math.min(...xs(back)) - base) < 1e-6, `${layers} layers: left edge at ${Math.min(...xs(back)).toFixed(2)}, facade at ${base}`);
    assert.ok(Math.abs(Math.max(...xs(back)) - (W - base)) < 1e-6, `${layers} layers: right edge`);
  }
});

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('the alley skyline stands out from the wall behind it, and lit windows show light', () => {
  const k = defaultKit();
  k.shell = { type: 'alley', gap: { w: 90, h: 230, d: 180 }, clearance: 2, params: {} };
  const c = compileKit(k);
  const board = k.materials.find((m) => m.id === 'chip2').color;
  const sh = alley();
  const sky = sh.decals.filter((d) => d.kind === 'sky');
  assert.equal(sky.length, 1, 'the back wall above the skyline is painted as sky');
  assert.ok(contrast(sky[0].color, board) >= 1.4, `sky ${sky[0].color} against board ${board}`);
  assert.ok(c.faces3d.some((f) => f.color === sky[0].color && f.n[1] < -0.9), 'the sky is in the 3D view, facing the front');
  const lit = [...sh.alley.buildings.flatMap((b) => b.windows), ...sh.alley.backdrop.blocks.flatMap((b) => b.windows)].filter((w) => w.lit);
  const panes = sh.decals.filter((d) => d.kind === 'diffuser');
  assert.ok(lit.length > 0);
  assert.equal(panes.length, lit.length, 'a vellum pane behind every lit window');
  for (const p of panes) assert.ok(lum(p.color) > 0.6, `pane ${p.color} reads as lit`);
  assert.ok(c.faces3d.filter((f) => f.color === panes[0].color).length >= panes.length);
  // panes sit behind the facade, in the light cavity, not in the street
  const { x0, x1 } = sh.alley.street;
  for (const p of panes) assert.ok(p.plane.o[0] < x0 || p.plane.o[0] > x1 || p.plane.n[1] !== 0, 'behind the facade');
});

test('the alley wire sits in its spacer notch with room to spare, and the spacer keeps a 3 mm leg', () => {
  for (const cavity of [undefined, 8, 10]) {
    const sh = alley(cavity ? { cavity } : {});
    const t = 2, c = sh.alley.cavity;
    const foot = sh.parts.find((p) => p.key === 'left-spacer1');
    const poly = foot.polys[0];
    const leg = poly[1][0], notchTop = poly[2][1];
    assert.ok(leg >= 3 - 1e-9, `cavity ${c}: leg ${leg}`);
    const wire = sh.lights.find((l) => l.side === 'left').wire.exit; // [x, z] world
    const u = wire[0] - t, v = wire[1] - t; // in the spacer's own coordinates
    assert.ok(u - 1.5 >= leg + 0.4, `cavity ${c}: ${(u - 1.5 - leg).toFixed(2)} mm to the leg`);
    assert.ok(c - (u + 1.5) >= 0.4, `cavity ${c}: ${(c - u - 1.5).toFixed(2)} mm to the facade`);
    assert.ok(notchTop - (v + 1.5) >= 0.5, `cavity ${c}: ${(notchTop - v - 1.5).toFixed(2)} mm above the wire`);
  }
});

// ------------------------------------------------------------- gable roof
const roofKit = (pitch = 40, ceiling = false) => {
  const k = defaultKit();
  k.items = [];
  k.openings = [];
  k.room.roof = { type: 'gable', pitch };
  k.room.ceiling = ceiling;
  return k;
};
const dims = (k) => {
  const s = 10 / k.scale, t = 2;
  return { t, W: k.room.width * s + 2 * t, D: k.room.depth * s + t, H: k.room.height * s + t + (k.room.ceiling ? t : 0) };
};

test('the gable under the roof is papered like the walls', () => {
  for (const pitch of [20, 40, 60]) {
    const k = roofKit(pitch);
    const c = compileKit(k);
    const { t, W, D, H } = dims(k);
    const paper = c.parts.find((p) => p.name === 'Gable wallpaper');
    assert.ok(paper, `pitch ${pitch}: a gable wallpaper part`);
    assert.equal(paper.group, 'Wallpaper');
    const face = c.faces3d.find((f) => f.part === paper.id);
    assert.ok(face, 'drawn in 3D');
    const pts = face.polys[0];
    const th = (pitch * Math.PI) / 180;
    for (const [x, y, z] of pts) {
      assert.ok(Math.abs(y - (D - t - 0.15)) < 0.01, 'on the gable, like the back wallpaper');
      assert.ok(x >= t - 1e-6 && x <= W - t + 1e-6, 'between the side walls');
      assert.ok(z >= H - 2 && z <= H + Math.min(x, W - x) * Math.tan(th) + 1e-6, `pitch ${pitch}: under the roof at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
    const top = Math.max(...pts.map((p) => p[2]));
    assert.ok(top > H + (W / 2) * Math.tan(th) - 4, `pitch ${pitch}: reaches up to the ridge (${(top - H).toFixed(1)} mm)`);
  }
  assert.equal(compileKit(roofKit(40, true)).parts.filter((p) => p.name === 'Gable wallpaper').length, 0, 'a ceiling hides the gable');
});

test('the roof overhangs the walls at the eaves and the front, rests on them, and cuts cleanly', () => {
  for (const pitch of [20, 30, 40, 50, 60]) {
    for (const ceiling of [false, true]) {
      const k = roofKit(pitch, ceiling);
      const c = compileKit(k);
      const { t, W, H } = dims(k);
      const roofIds = new Set(c.parts.filter((p) => p.group === 'Roof').map((p) => p.id));
      const faces = c.faces3d.filter((f) => roofIds.has(f.part));
      assert.ok(faces.length >= 3, 'roof faces carry their part');
      const all = faces.flatMap((f) => f.polys[0]);
      const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]));
      const minY = Math.min(...all.map((p) => p[1]));
      assert.ok(minX <= -2, `pitch ${pitch}: eave ${minX.toFixed(2)} mm past the left wall's outer face`);
      assert.ok(maxX >= W + 2, `pitch ${pitch}: eave ${(maxX - W).toFixed(2)} mm past the right wall`);
      assert.ok(minY <= -2, `pitch ${pitch}: ${(-minY).toFixed(2)} mm over the front`);
      // each slope sits on its wall's top and doesn't cut into it
      for (const f of faces.filter((q) => Math.abs(q.n[0]) > 0.1 && q.n[2] > 0.1)) {
        const o = f.polys[0][0];
        const wallX = f.n[0] < 0 ? [0, t / 2, t] : [W, W - t / 2, W - t];
        const d = wallX.map((x) => (x - o[0]) * f.n[0] + (H - o[2]) * f.n[2]);
        assert.ok(d.every((v) => v <= -t + 1e-6), `pitch ${pitch}: the wall top is under the slope (${d.map((v) => v.toFixed(2))})`);
        assert.ok(Math.abs(Math.max(...d) + t) < 1e-6, `pitch ${pitch}: the slope rests on the wall`);
      }
      // (past 50° the gable's tip at the ridge is a hair under 3 mm: a steep roof's own shape)
      const strips = c.warnings.filter((w) => /^Roof:/.test(w.msg));
      if (pitch <= 50) assert.deepEqual(strips.map((w) => w.msg), [], `pitch ${pitch}${ceiling ? ' with ceiling' : ''}`);
    }
  }
});

// -------------------------------------------------------------- placement
test('room types keep furniture out of walls, doorways and each other', () => {
  for (const rt of ROOM_TYPES) assert.deepEqual(placementProblems(applyRoomType(defaultKit(), rt.id)), [], rt.id);
});

test('gallery kits keep furniture out of walls, doorways and each other', () => {
  const dir = new URL('../kits/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.kit.json'))) {
    const { kit } = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    assert.deepEqual(placementProblems(kit), [], f);
  }
});

// -------------------------------------------------------------------- trim
// what a window or door shows behind it in the 3D view: the light stage
const BEHIND = '#e9d6b2';

test('window and door trim stands out against the light through its opening', () => {
  for (const rt of ROOM_TYPES) {
    const k = applyRoomType(defaultKit(), rt.id);
    if (!k.openings.some((o) => o.trim)) continue;
    const c = compileKit(k);
    const ids = new Set(c.parts.filter((p) => p.group === 'Window & door trim').map((p) => p.id));
    const faces = c.faces3d.filter((f) => ids.has(f.part));
    assert.equal(faces.length, ids.size, `${rt.id}: every frame is drawn`);
    for (const f of faces) assert.ok(contrast(f.color, BEHIND) >= 1.6, `${rt.id}: trim ${f.color} against ${BEHIND}: ${contrast(f.color, BEHIND).toFixed(2)}`);
  }
});

test('a nook switched on and off again, with nothing changed inside it, gives the room back exactly', () => {
  for (const scale of [24, 12]) {
    const kit = defaultKit();
    kit.scale = scale;
    const before = structuredClone({ items: kit.items, openings: kit.openings, lighting: kit.lighting, room: kit.room });
    setShellType(kit, 'nook');
    kit.shell.gap.d = 150;
    syncShellRoom(kit);
    setShellType(kit, 'alley');
    setShellType(kit, '');
    takeShellRefit();
    assert.deepEqual({ items: kit.items, openings: kit.openings, lighting: kit.lighting, room: kit.room }, before, `1:${scale}`);
  }
});

test('a shell\'s saved room contents from a link or file are cleaned like the kit\'s own', async () => {
  const { normalizeKit } = await import('../src/app/kitio.js');
  const hostile = defaultKit();
  hostile.shell = { type: 'nook', gap: { w: 200, h: 250, d: 180 }, params: {},
    contentsBefore: { items: Array.from({ length: 2000 }, () => ({ type: 'chair', x: 0, y: 0, rot: 0 })), openings: [{ kind: 'window', wall: 'back', pos: 1e9, sill: 1e9, width: 40, height: 40 }] } };
  const k = normalizeKit(hostile);
  k.shell.contentsFitted = JSON.stringify({ items: k.items, openings: k.openings, leds: k.lighting?.leds });
  setShellType(k, null);
  assert.ok(k.items.length <= 500, `${k.items.length} items`);
  assert.ok(k.openings.every((o) => o.pos <= 1000 && o.sill <= 1000), JSON.stringify(k.openings));
  assert.ok(kitInputProblems(hostile).some((p) => p.startsWith('shell.contentsBefore.')), 'reported');
});
