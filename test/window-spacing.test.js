// Adding a window to the back wall spaces the wall's windows evenly along it,
// instead of stacking each new one in the middle on top of the last.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKit } from '../src/catalog.js';
import { spaceWindows } from '../src/plan.js';

const win = (pos, extra = {}) => ({ wall: 'back', kind: 'window', pos, sill: 90, width: 60, height: 90, trim: true, ...extra });

test('one, two and three windows on the back wall sit at even spacing along it', () => {
  const kit = defaultKit();
  kit.room.width = 300;
  kit.openings = [win(150)];
  spaceWindows(kit, 'back');
  assert.deepEqual(kit.openings.map((o) => o.pos), [150]);
  kit.openings.push(win(150));
  spaceWindows(kit, 'back');
  assert.deepEqual(kit.openings.map((o) => o.pos), [100, 200]);
  kit.openings.push(win(150, { kind: 'arch' }));
  spaceWindows(kit, 'back');
  // the new one starts in the middle, so it takes the middle place
  assert.deepEqual(kit.openings.map((o) => o.pos).sort((a, b) => a - b), [75, 150, 225]);
});

test('doors and other walls stay where they are; windows keep their left-to-right order', () => {
  const kit = defaultKit();
  kit.room.width = 400; kit.room.depth = 300;
  kit.openings = [win(300), { wall: 'back', kind: 'door', pos: 40, sill: 0, width: 80, height: 200 }, win(50, { kind: 'round' }), win(120, { wall: 'right' })];
  spaceWindows(kit, 'back');
  assert.deepEqual(kit.openings.map((o) => [o.kind, o.pos]), [['window', 267], ['door', 40], ['round', 133], ['window', 120]]);
});

test('the left and right walls space along the room depth', () => {
  const kit = defaultKit();
  kit.room.depth = 200;
  kit.openings = [win(10, { wall: 'left' }), win(20, { wall: 'left' })];
  spaceWindows(kit, 'left');
  assert.deepEqual(kit.openings.map((o) => o.pos), [67, 133]);
});
