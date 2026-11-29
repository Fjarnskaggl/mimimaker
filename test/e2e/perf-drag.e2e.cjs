// Dragging a piece with the move handles in the sketch 3D view redraws the
// whole scene. Pointer moves come faster than frames (and coalesced events
// can arrive in bursts), so a redraw per move did work nobody saw: ~60–100 ms
// a move in a crowded room. The budget counts scene redraws, which is
// deterministic: at most one per animation frame, showing the latest move.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const STAGE = '.stage';

/** Press the x handle, send `n` moves in one go (as a burst of coalesced events), count scene redraws then and a frame later. */
const burst = (page, n, end) => page.evaluate(async ({ n, end }) => {
  const stage = document.querySelector('.stage');
  let draws = 0;
  const tally = (list) => { for (const m of list) for (const a of m.addedNodes) if (a.matches?.('svg.scene-svg')) draws++; };
  const watch = new MutationObserver(tally);
  watch.observe(stage, { childList: true });
  const h = document.querySelector('.t6-gizmo [data-handle="x"]');
  const r = (h.querySelector('.knob') || h).getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const ev = (type, dx) => new PointerEvent(type, { clientX: x + dx, clientY: y, bubbles: true, cancelable: true, pointerId: 1, buttons: 1, isPrimary: true });
  h.dispatchEvent(ev('pointerdown', 0));
  const before = stage.querySelector('svg.scene-svg').outerHTML;
  for (let i = 1; i <= n; i++) h.dispatchEvent(ev('pointermove', i * 4));
  tally(watch.takeRecords()); // the observer reports later; count what the moves did right now
  const during = draws;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const shown = stage.querySelector('svg.scene-svg').outerHTML;
  const afterFrame = draws;
  h.dispatchEvent(ev(end, n * 4));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  watch.disconnect();
  return { during, afterFrame, moved: shown !== before, final: stage.querySelector('svg.scene-svg').outerHTML, before };
}, { n, end });

test('perf budget: dragging a piece in the sketch 3D view redraws the scene once a frame, not once a move', async () => {
  const page = await F.openApp(browser, URL);
  await F.settled(page, STAGE);
  const p = await F.pickPoint(page, 2);
  assert.ok(p, 'the nightstand is visible');
  await page.mouse.click(p.x, p.y);
  await page.locator('.t6-gizmo [data-handle="x"]').waitFor({ state: 'attached', timeout: 10000 });
  assert.equal(await page.evaluate(() => document.querySelector('.stage').dataset.renderer), 'svg');

  // a cancelled drag: the piece shows where it's dragged, then goes back
  const x0 = await page.evaluate(() => window.mimimaker.kit.items[2].x);
  const cancelled = await burst(page, 12, 'pointercancel');
  assert.ok(cancelled.during <= 1, `${cancelled.during} redraws during a burst of 12 moves`);
  assert.ok(cancelled.afterFrame <= 2, `${cancelled.afterFrame} redraws by the next frame`);
  assert.ok(cancelled.moved, 'the frame showed the piece moved');
  assert.equal(cancelled.final, cancelled.before, 'cancelling put the piece back');
  assert.equal(await page.evaluate(() => window.mimimaker.kit.items[2].x), x0, 'and left the kit alone');

  // a kept drag lands where the last move put it
  const kept = await burst(page, 12, 'pointerup');
  assert.ok(kept.during <= 1 && kept.afterFrame <= 2, `${kept.during} / ${kept.afterFrame} redraws`);
  assert.ok(kept.moved);
  const x1 = await page.evaluate(() => window.mimimaker.kit.items[2].x);
  assert.notEqual(x1, x0, 'the piece moved');
  assert.deepEqual(page.problems(), []);
  await page.close();
});
