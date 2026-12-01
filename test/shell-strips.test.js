// The thin-strip compile warning (#149) measures every part, the ones a
// book-nook shell makes for itself included. A default shell must not ask the
// user to fix strips they can't reach: the shells keep their own wire holes,
// spacers, roof steps and stair tabs at least the cutter's minimum, a door
// sill on a shell wall is glued along its joint like the room's, and an
// opening that already runs off its wall isn't reported twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { compileKit } from '../src/kit.js';
import { CATALOG, defaultKit } from '../src/catalog.js';
import { soloKit } from '../src/build/attach.js';
import { SHELLS } from '../src/shells/index.js';
import { MACHINES } from '../src/materials.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';

const stripWarnings = (c) => c.warnings.filter((w) => /strip/.test(w.msg)).map((w) => w.msg);
const GAPS = { small: { w: 120, h: 160, d: 110 }, default: { w: 200, h: 250, d: 180 }, large: { w: 380, h: 420, d: 320 } };
const shellKit = (type, gap, scale, machine, params = {}) => ({ ...defaultKit(), scale, machine, shell: { type, gap, params } });

for (const type of Object.keys(SHELLS)) {
  test(`${type} shell: no thin-strip warnings at its defaults, any gap, 1:24 or 1:12, on any machine`, () => {
    for (const [gn, gap] of Object.entries(GAPS)) {
      for (const scale of [24, 12]) {
        for (const machine of Object.keys(MACHINES)) {
          const c = compileKit(shellKit(type, gap, scale, machine));
          assert.deepEqual(stripWarnings(c), [], `${type} ${gn} gap, 1:${scale}, ${machine}`);
        }
      }
    }
  });
}

test("the nook's door sill on its shell wall is not flagged as a thin strip", () => {
  for (const scale of [24, 12]) {
    for (const machine of ['maker', 'laser']) {
      const kit = shellKit('nook', GAPS.default, scale, machine);
      const door = kit.openings.find((o) => o.kind === 'archdoor' && o.wall === 'right');
      assert.ok(door, 'the default kit has a door on the right wall');
      door.pos = 130; // where it fits the nook's side wall at both scales (the Rolife-size room has it further back)
      const c = compileKit(kit);
      const wall = c.parts.find((p) => p.group === 'Shell' && p.name === 'Right wall');
      assert.ok(wall && wall.polys.length > 1, 'the door is cut through the shell wall');
      assert.ok(!c.warnings.some((w) => /^Right wall .*doesn't fit inside the wall/.test(w.msg)), 'the door fits');
      assert.deepEqual(stripWarnings(c), [], `1:${scale} ${machine}`);
    }
  }
});

test('an opening that runs off its wall is warned about once, not again as a thin strip', () => {
  const kit = shellKit('nook', GAPS.small, 12, 'maker');
  const c = compileKit(kit);
  assert.ok(c.warnings.some((w) => /doesn't fit inside the wall/.test(w.msg)), JSON.stringify(c.warnings));
  assert.deepEqual(stripWarnings(c), []);
  // the same in a plain room box: a door too tall for its wall
  const room = defaultKit();
  room.openings = room.openings.map((o) => (o.kind === 'archdoor' ? { ...o, height: room.room.height + 40 } : o));
  const r = compileKit(room);
  assert.ok(r.warnings.some((w) => /doesn't fit inside the wall/.test(w.msg)), JSON.stringify(r.warnings));
  assert.deepEqual(stripWarnings(r), []);
});

test('room types and gallery kits still get no thin-strip warnings', () => {
  for (const rt of ROOM_TYPES) {
    assert.deepEqual(stripWarnings(compileKit(applyRoomType(defaultKit(), rt.id))), [], rt.id);
  }
  const dir = new URL('../kits/', import.meta.url).pathname;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.kit.json'))) {
    assert.deepEqual(stripWarnings(compileKit(JSON.parse(readFileSync(dir + f, 'utf8')).kit)), [], f);
  }
});

test('a user-made thin strip inside a nook shell is still reported: the check still runs there', () => {
  // a felt curtain at its smallest, in a book nook instead of a room box
  const def = CATALOG.curtains;
  const params = Object.fromEntries(def.params.filter((q) => q.type === 'number').map((q) => [q.key, q.min]));
  const kit = { ...soloKit({ ...defaultKit(), scale: 24 }, 'curtains', params, 'felt'), shell: { type: 'nook', gap: GAPS.large, params: {} } };
  const ws = stripWarnings(compileKit(kit));
  assert.ok(ws.length > 0);
  for (const msg of ws) assert.match(msg, /curtain/i, msg);
});
