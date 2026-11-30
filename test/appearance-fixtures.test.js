// Fixtures and finish: mirrors and pictures fill their frames, basins are
// recessed, the stove has burners, fronts have handles, the floor lamp's
// shade is paper even in board, the piano's keys sit at playing height, and
// the alley's skyline stands out against the sky.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, defaultMaterialFor } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { soloKit, attachmentReport } from '../src/build/attach.js';
import { PAINTS } from '../src/pieces/paints.js';
import { SKY } from '../src/shells/alley.js';

const base = defaultKit();
function compileSolo(type, params = {}, material) {
  const kit = soloKit(base, type, params, material ?? defaultMaterialFor(CATALOG[type], base.materials));
  return { kit, c: compileKit(kit) };
}
const mine = (c) => { const g = c.groups.at(-1).title; return c.parts.filter((p) => p.group === g); };
const facesNamed = (c, re) => { const ids = new Set(mine(c).filter((p) => re.test(p.name)).map((p) => p.id)); return c.faces3d.filter((f) => ids.has(f.part)); };
const lum = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };

test('mirrors and pictures fill their frames', () => {
  for (const [type, re, paint] of [['mirror', /^Mirror$/, 'mirror'], ['dressingtable', /^Mirror$/, 'mirror'], ['frame', /^Picture$/, null]]) {
    const { c } = compileSolo(type);
    const faces = facesNamed(c, re);
    assert.ok(faces.length, `${type}: ${mine(c).map((p) => p.name).join(', ')}`);
    assert.ok(faces.every((f) => f.paint), `${type}: painted`);
    if (paint) assert.ok(faces.every((f) => f.color === PAINTS[paint].hex), `${type}: ${paint}`);
  }
});

test('the sink and vanity have a recessed basin under the hole', () => {
  for (const type of ['sink', 'vanity']) {
    const { c } = compileSolo(type);
    const basin = facesNamed(c, /^Basin/);
    assert.ok(basin.length, `${type}: ${mine(c).map((p) => p.name).join(', ')}`);
    const top = Math.max(...c.faces3d.filter((f) => f.item === 0).flatMap((f) => f.polys[0].map((q) => q[2])));
    const low = Math.min(...basin.flatMap((f) => f.polys[0].map((q) => q[2])));
    assert.ok(top - low > 3, `${type}: basin ${(top - low).toFixed(1)} mm deep`);
  }
});

test('the stove has dark burners on top', () => {
  const { c } = compileSolo('stove');
  const burners = facesNamed(c, /^Burner/);
  assert.equal(new Set(mine(c).filter((p) => /^Burner/.test(p.name)).map((p) => p.name)).size, 4);
  assert.ok(burners.every((f) => lum(f.color) < 0.2));
});

test('cabinets, drawers and doors have handles', () => {
  for (const [type, n] of [['counter', 2], ['dresser', 4], ['nightstand', 2], ['wardrobe', 2], ['sideboard', 3], ['cabinet', 3]]) {
    const { c } = compileSolo(type);
    const handles = mine(c).filter((p) => /^Handle/.test(p.name));
    assert.equal(handles.length, n, `${type}: ${handles.length} handles`);
  }
});

test('the floor lamp shade is paper even when the lamp is cut from board', () => {
  const { kit, c } = compileSolo('floorlamp', {}, 'bass16');
  const shade = mine(c).filter((p) => /^Shade/.test(p.name));
  assert.ok(shade.length);
  for (const p of shade) assert.equal(kit.materials.find((m) => m.id === p.material).kind, 'card', p.name);
});

test('the piano keyboard sits at about 72 cm', () => {
  const { kit, c } = compileSolo('piano');
  const keys = facesNamed(c, /^Keybed/);
  const z = Math.max(...keys.flatMap((f) => f.polys[0].map((q) => q[2]))) - Math.min(...c.faces3d.filter((f) => f.item === 0).flatMap((f) => f.polys[0].map((q) => q[2])));
  const cm = (z * kit.scale) / 10;
  assert.ok(cm > 68 && cm < 76, `keys at ${cm.toFixed(1)} cm`);
});

test('the reworked pieces still build', () => {
  for (const type of ['mirror', 'dressingtable', 'frame', 'bathcabinet', 'sink', 'vanity', 'stove', 'counter', 'dresser', 'nightstand', 'wardrobe', 'sideboard', 'cabinet', 'island', 'floorlamp', 'piano']) {
    const def = CATALOG[type];
    for (const m of [undefined, 'card110', 'bass16']) {
      for (const params of [{}, Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.min])), Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.max]))]) {
        const kit = soloKit(base, type, params, m ?? defaultMaterialFor(def, base.materials));
        const c = compileKit(kit);
        const [r] = attachmentReport(kit, c);
        const tag = `${type} ${m ?? 'default'} ${JSON.stringify(params)}`;
        assert.deepEqual(r.floating.map((p) => p.name), [], `${tag} floats`);
        assert.deepEqual(r.crossings, [], `${tag} crossings`);
      }
    }
  }
});

test('the alley skyline is a dark silhouette against the pale sky', () => {
  const kit = { ...defaultKit(), shell: { type: 'alley', gap: { w: 90, h: 230, d: 180 }, clearance: 2, params: {} } };
  const c = compileKit(kit);
  const ids = new Set(c.parts.filter((p) => /Skyline backdrop/.test(p.name)).map((p) => p.id));
  const faces = c.faces3d.filter((f) => ids.has(f.part));
  assert.ok(faces.length);
  for (const f of faces) {
    assert.equal(f.paint, true);
    assert.ok(lum(SKY) - lum(f.color) > 0.35, `skyline ${f.color} vs sky ${SKY}`);
  }
  assert.ok(c.groups.some((g) => g.steps.some((s) => /skyline/i.test(s) && /paint|colour/i.test(s))));
});

test('a basin drops in through its hole and hangs from a rim on top', () => {
  for (const type of ['sink', 'vanity']) {
    for (const m of ['chip2', 'card110']) {
      const { c } = compileSolo(type, {}, m);
      const parts = mine(c);
      const top = parts.find((p) => / top$/.test(p.name) || / net$/.test(p.name));
      const rim = parts.find((p) => /^Basin rim$/.test(p.name));
      assert.ok(rim, `${type} in ${m}: ${parts.map((p) => p.name).join(', ')}`);
      // the basin's plan fits inside the hole, so it goes in from above
      const hole = c.faces3d.filter((f) => f.part === top.id && f.polys.length > 1 && Math.abs(f.n[2]) > 0.99).map((f) => f.polys[1])[0];
      if (hole) {
        const basin = c.faces3d.filter((f) => parts.some((p) => p.id === f.part && /^Basin (net|bottom|front|back|left|right)/.test(p.name)));
        const xs = hole.map((q) => q[0]), ys = hole.map((q) => q[1]);
        for (const q of basin.flatMap((f) => f.polys[0])) {
          assert.ok(q[0] >= Math.min(...xs) - 0.01 && q[0] <= Math.max(...xs) + 0.01 && q[1] >= Math.min(...ys) - 0.01 && q[1] <= Math.max(...ys) + 0.01, `${type} in ${m}: basin inside the hole`);
        }
      }
    }
  }
});

test('parts cut from paper fall back to card, with one warning, when the kit has no paper', () => {
  const kit = defaultKit();
  kit.materials = kit.materials.filter((m) => m.id !== 'paper');
  kit.items = [{ type: 'stove', material: 'chip2', params: {}, x: 10, y: 10, rot: 0 }];
  const c = compileKit(kit);
  const burners = c.parts.filter((p) => /^Burner/.test(p.name));
  assert.ok(burners.length);
  for (const p of burners) assert.equal(kit.materials.find((m) => m.id === p.material).kind, 'card');
  assert.equal(c.warnings.filter((w) => /paper/i.test(w.msg)).length, 1);
});

test('the dressing-table mirror is left out when its opening is too small to cut', () => {
  const kit = soloKit(base, 'dressingtable', { w: 60, mh: 30 }, 'bass16');
  kit.scale = 48;
  const c = compileKit(kit);
  assert.deepEqual(c.warnings.filter((w) => /Mirror .*strip/.test(w.msg)).map((w) => w.msg), []);
});

test('the guide glues a picture or mirror on before its frame', async () => {
  const { buildSteps } = await import('../src/build/steps.js');
  for (const [type, a, b] of [['frame', 'picture', 'frame'], ['mirror', 'mirror (', 'mirror rim']]) {
    const { kit, c } = compileSolo(type);
    const text = buildSteps(kit, c).map((s) => s.text.join(' ')).join(' ').toLowerCase();
    assert.ok(text.indexOf(a) >= 0 && text.indexOf(a) < text.indexOf(b), `${type}: ${text}`);
  }
});
