// Appearance pass: pieces read as what they are, not as plain card blocks.
// Parts can be painted a colour of their own (leaves green, a menu board
// black, a row of books in different cloth colours), and the build steps say
// which colour to use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, defaultKit, defaultMaterialFor } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { soloKit } from '../src/build/attach.js';
import { validatePiece } from '../src/pieces/schema.js';
import { PAINTS } from '../src/pieces/paints.js';

const base = defaultKit();
function compileSolo(type, params = {}, material) {
  const kit = soloKit(base, type, params, material ?? defaultMaterialFor(CATALOG[type], base.materials));
  return { kit, c: compileKit(kit) };
}
const facesOf = (c, re) => {
  const ids = new Set(c.parts.filter((p) => p.group !== 'Room box' && re.test(p.name)).map((p) => p.id));
  return c.faces3d.filter((f) => ids.has(f.part));
};
const lum = (hex) => {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const greenish = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return g > r + 15 && g > b + 15;
};

test('every paint has a colour and a name to write in the steps', () => {
  for (const [key, p] of Object.entries(PAINTS)) {
    assert.match(p.hex, /^#[0-9a-f]{6}$/, key);
    assert.ok(p.name && typeof p.name === 'string', key);
  }
});

test('leaves are green, whatever the sheet material is', () => {
  const cases = [['plant', /^Leaves/], ['littleplant', /^Leaves/], ['pottedtree', /^Crown/], ['planter', /^Greenery/]];
  for (const [type, re] of cases) {
    for (const m of [undefined, 'card110']) {
      const { c } = compileSolo(type, {}, m);
      const faces = facesOf(c, re);
      assert.ok(faces.length, `${type}: leaf faces drawn`);
      for (const f of faces) {
        assert.ok(greenish(f.color), `${type} in ${m ?? 'default'}: leaves are ${f.color}`);
        assert.equal(f.paint, true, `${type}: leaves are painted, so the 3D view shows their own colour`);
      }
      const pot = facesOf(c, /^(Pot|Planter)/);
      assert.ok(pot.every((f) => !greenish(f.color)), `${type}: the pot keeps its own colour`);
    }
  }
});

test('the menu board and the TV screen are dark', () => {
  for (const [type, re] of [['chalkboard', /^Menu board/], ['tv', /^TV/]]) {
    const { c } = compileSolo(type);
    const faces = facesOf(c, re);
    assert.ok(faces.length, type);
    for (const f of faces) assert.ok(lum(f.color) < 0.2, `${type} is ${f.color}`);
  }
});

test('the steps say which colour a painted part takes', () => {
  const { c } = compileSolo('plant');
  const steps = c.groups.at(-1).steps.join('\n');
  assert.match(steps, new RegExp(PAINTS.leaf.name));
});

test('a row of books has different cover colours and depths', () => {
  for (const type of ['bookrow', 'books']) {
    const { c } = compileSolo(type);
    const books = c.parts.filter((p) => /^Book \d+/.test(p.name));
    const colours = new Map();
    for (const p of books) {
      const book = p.name.match(/^Book (\d+)/)[1];
      for (const f of c.faces3d.filter((x) => x.part === p.id)) {
        colours.set(book, f.color);
        assert.equal(f.paint, true, `${type}: book ${book} is painted`);
      }
    }
    assert.ok(new Set(colours.values()).size >= 3, `${type}: ${[...new Set(colours.values())].join(', ')}`);
  }
  // depth varies along a row, so the spines don't line up into one block
  const { c } = compileSolo('bookrow');
  const ys = new Map();
  for (const p of c.parts.filter((x) => /^Book \d+/.test(x.name))) {
    const book = p.name.match(/^Book (\d+)/)[1];
    const pts = c.faces3d.filter((f) => f.part === p.id).flatMap((f) => f.polys[0]);
    const span = Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1]));
    ys.set(book, Math.max(ys.get(book) ?? 0, span));
  }
  const spans = [...ys.values()];
  assert.ok(Math.max(...spans) - Math.min(...spans) > 0.5, `book depths ${spans.map((v) => v.toFixed(1)).join(', ')}`);
});

test('a piece may only name paints that exist', () => {
  const piece = {
    id: 'swatch', label: 'Swatch', theme: 'Test', placement: 'floor', mat: 'card',
    params: [{ key: 'w', label: 'W', type: 'number', min: 1, max: 9, unit: 'cm' }], defaults: { w: 5 },
    size: ['w', 'w', 'w'],
    components: [{ kind: 'box', name: 'Swatch', size: ['w', 'w', 'w'], faces: 'all', paint: "'tartan'" }],
  };
  assert.match(validatePiece(piece).join('\n'), /paint/);
  piece.components[0].paint = "'leaf'";
  assert.deepEqual(validatePiece(piece), []);
  piece.components[0].paint = "w > 3 ? 'leaf' : 'black'";
  assert.deepEqual(validatePiece(piece), []);
  // a select option may be compared, but never given as the paint itself
  piece.params.push({ key: 'kind', label: 'Kind', type: 'select', options: ['fern', 'moss'] });
  piece.defaults.kind = 'fern';
  piece.components[0].paint = "kind == 'moss' ? 'fern' : 'leaf'";
  assert.deepEqual(validatePiece(piece), []);
  piece.components[0].paint = "kind == 'fern' ? 'moss' : 'leaf'";
  assert.match(validatePiece(piece).join('\n'), /unknown paint "moss"/);
  // an expression that names no paint at all can't give one
  piece.components[0].paint = 'kind';
  assert.match(validatePiece(piece).join('\n'), /paint/);
});

test('the colour step fits the part: outer layers of a laminated book, paint for board', () => {
  const { c } = compileSolo('bookrow', {}, 'bass16');
  const step = c.groups.at(-1).steps.find((s) => /^Before gluing, colour/.test(s));
  assert.ok(step, 'a colour step');
  assert.doesNotMatch(step, /^[^(]*cut them from card/, 'board is painted, not swapped for card');
  const card = compileSolo('bookrow', {}, 'card110').c;
  const cardStep = card.groups.at(-1).steps.find((s) => /^Before gluing, colour/.test(s));
  const book1 = card.parts.filter((p) => /^Book 1 layer/.test(p.name)).map((p) => p.id);
  assert.ok(book1.length > 2, 'book 1 is several layers');
  for (const id of book1.slice(1, -1)) assert.doesNotMatch(cardStep, new RegExp(`#${id}\\b`), `inner layer #${id} isn't coloured`);
});

test('notes no longer repeat the colour the step already gives', () => {
  for (const type of ['plant', 'littleplant', 'planter', 'chalkboard', 'tv']) {
    assert.doesNotMatch(CATALOG[type].note, /green card|black card|Paint the greenery/i, type);
  }
});
