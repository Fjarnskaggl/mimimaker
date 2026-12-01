// Light holes and the power box against the room: the box mustn't cover a
// window or door, and an LED's hole (not just its centre) must stay clear of
// openings, the wall joints and the other LEDs' holes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { compileKit } from '../src/kit.js';
import { defaultKit } from '../src/catalog.js';
import { ROOM_TYPES, applyRoomType } from '../src/templates.js';

const msgs = (kit) => compileKit(kit).warnings.map((w) => (typeof w === 'string' ? w : w.msg));
const NEW = [/power box sits over a window or door/i, /hole runs into a window or door/i, /hole is on the wall joint/i, /holes overlap/i];
const isNew = (m) => NEW.some((re) => re.test(m));

function kitWith(leds, power) {
  // the reading nook as it was laid out at 1:24: back wall 300 cm with an arch centred at 175 cm, 80 wide, sill 90, 120 tall
  const kit = { ...defaultKit(), scale: 24 };
  kit.room = { ...kit.room, width: 300, depth: 220, height: 260 };
  kit.openings = [{ wall: 'back', kind: 'arch', pos: 175, sill: 90, width: 80, height: 120, trim: true }, { wall: 'right', kind: 'archdoor', pos: 130, sill: 0, width: 85, height: 210, trim: true }];
  kit.lighting.enabled = true;
  if (leds) kit.lighting.leds = leds;
  if (power) kit.lighting.power = { ...kit.lighting.power, ...power };
  return kit;
}

test('a power box over the back window of the default kit is warned about', () => {
  const m = msgs(kitWith(null, { wall: 'back', pos: 175, elev: 150 }));
  assert.ok(m.some((x) => /power box sits over a window or door/i.test(x)), m.join('\n'));
});

test('a power box over the door in a side wall is warned about', () => {
  const m = msgs(kitWith(null, { wall: 'right', pos: 130, elev: 100 }));
  assert.ok(m.some((x) => /power box sits over a window or door/i.test(x)), m.join('\n'));
});

test('a wall LED just outside a window edge: its hole runs into the opening', () => {
  const m = msgs(kitWith([{ name: 'Edge', mount: 'wall', wall: 'back', pos: 215.1, elev: 130, color: 'warm' }]));
  assert.ok(m.some((x) => /L1.*hole runs into a window or door/i.test(x)), m.join('\n'));
  assert.ok(!m.some((x) => /L1.* sits inside a window or door opening/.test(x)), 'its centre is outside, so not "inside"');
});

test('a wall LED well clear of the window gets no hole warning', () => {
  const m = msgs(kitWith([{ name: 'Clear', mount: 'wall', wall: 'back', pos: 240, elev: 130, color: 'warm' }]));
  assert.deepEqual(m.filter(isNew), []);
});

test('a floor LED at x = 0, y = 0 has its hole on the wall joint', () => {
  const m = msgs(kitWith([{ name: 'Corner', mount: 'floor', x: 0, y: 0, color: 'warm' }]));
  assert.ok(m.some((x) => /L1.*hole is on the wall joint/i.test(x)), m.join('\n'));
});

test('a ceiling LED hard against the back wall has its hole on the wall joint', () => {
  const kit = kitWith([{ name: 'Back', mount: 'ceiling', x: 150, y: 217, color: 'warm' }]);
  kit.room.ceiling = true;
  const m = msgs(kit);
  assert.ok(m.some((x) => /L1.*hole is on the wall joint/i.test(x)), m.join('\n'));
});

test('two LEDs almost on top of each other: their holes overlap', () => {
  const m = msgs(kitWith([
    { name: 'A', mount: 'wall', wall: 'back', pos: 60, elev: 150, color: 'warm' },
    { name: 'B', mount: 'wall', wall: 'back', pos: 60.008, elev: 150, color: 'warm' },
  ]));
  assert.ok(m.some((x) => /L1.*L2.*holes overlap/i.test(x)), m.join('\n'));
});

test('two floor LEDs close together overlap too; far apart they do not', () => {
  const near = msgs(kitWith([{ mount: 'floor', x: 100, y: 100 }, { mount: 'floor', x: 100.2, y: 100 }]));
  assert.ok(near.some((x) => /holes overlap/i.test(x)), near.join('\n'));
  const far = msgs(kitWith([{ mount: 'floor', x: 100, y: 100 }, { mount: 'floor', x: 140, y: 100 }]));
  assert.deepEqual(far.filter(isNew), []);
});

test('the default kit, every room type and every gallery kit get none of these warnings', () => {
  const kits = [['default', defaultKit()], ...ROOM_TYPES.map((rt) => [rt.id, applyRoomType(defaultKit(), rt.id)])];
  for (const f of readdirSync(new URL('../kits/', import.meta.url)).filter((f) => f.endsWith('.kit.json'))) {
    kits.push([f, JSON.parse(readFileSync(new URL(`../kits/${f}`, import.meta.url), 'utf8')).kit]);
  }
  for (const [name, kit] of kits) for (const scale of [24, 12]) {
    assert.deepEqual(msgs({ ...kit, scale }).filter(isNew), [], `${name} 1:${scale}`);
  }
});
