// Keyboard focus survives the app's own rebuilds. The inspector re-renders on
// every select and restructure, dialogs and popovers close, the Pieces drawer
// opens and shuts: none of it may drop focus onto <body>, where the 3D view's
// shortcuts (arrows nudge, R turns, Delete removes) would then take the next
// key meant for the control that was focused. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

/** What has focus: a short description, 'BODY' when nothing does. */
const focused = (page) => page.evaluate(() => {
  const a = document.activeElement;
  if (!a || a === document.body) return 'BODY';
  return a.id ? `#${a.id}` : `${a.tagName}${a.getAttribute('aria-label') ? `[${a.getAttribute('aria-label')}]` : ''}:${a.textContent.trim().slice(0, 30)}`;
});
const where = async (page, i) => { const it = (await F.kit(page)).items[i]; return { x: it.x, y: it.y, rot: it.rot }; };

test('arrow keys on a piece\'s Material select change the material and never move the piece', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-select-item="0"]');
  const before = await where(page, 0);
  const mat0 = (await F.kit(page)).items[0].material;
  const select = page.locator('#sidebar select[aria-label="Material"]');
  await select.focus();
  await page.keyboard.press('ArrowDown');
  await F.frames(page, 2);
  assert.notEqual((await F.kit(page)).items[0].material, mat0, 'the material changed');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Material', 'focus stays on the Material select');
  await page.keyboard.press('ArrowDown');
  await F.frames(page, 2);
  assert.deepEqual(await where(page, 0), before, 'the piece did not move');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Material', 'still on the Material select');
  F.assertClean(page);
  await page.context().close();
});

test('Enter on a pieces-list row, then Done, keeps focus in the inspector, not on body', async () => {
  const page = await F.openApp(browser, URL);
  await page.focus('[data-select-item="0"]');
  await page.keyboard.press('Enter');
  await F.frames(page, 2);
  assert.match(await F.inspectorTitle(page), /bookshelf/i);
  const after = await page.evaluate(() => !!document.activeElement?.closest('#sidebar'));
  assert.ok(after, `focus stays in the inspector (on ${await focused(page)})`);
  const before = await where(page, 0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('r');
  await F.frames(page, 2);
  assert.deepEqual(await where(page, 0), before, 'keys after picking from the list do not move or turn the piece');

  await page.locator('#sidebar [data-action=back]').focus();
  await page.keyboard.press('Enter');
  await F.frames(page, 2);
  assert.match(await F.inspectorKind(page), /room/i);
  assert.notEqual(await focused(page), 'BODY', 'Done leaves focus in the inspector');
  assert.ok(await page.evaluate(() => !!document.activeElement?.closest('#sidebar')));
  F.assertClean(page);
  await page.context().close();
});

test('Rotate and Duplicate from the keyboard keep focus on their buttons', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-select-item="2"]');
  const rotate = page.locator('#sidebar .insp-actions button', { hasText: 'Rotate' });
  await rotate.focus();
  await page.keyboard.press('Enter');
  await F.frames(page, 2);
  assert.match(await focused(page), /Rotate/, 'focus back on Rotate');
  const n = (await F.kit(page)).items.length;
  await page.locator('#sidebar .insp-actions button', { hasText: 'Duplicate' }).focus();
  await page.keyboard.press('Enter');
  await F.frames(page, 2);
  assert.equal((await F.kit(page)).items.length, n + 1);
  assert.match(await focused(page), /Duplicate/, 'focus back on Duplicate');
  F.assertClean(page);
  await page.context().close();
});

test('a focus that fell to body from a sidebar rebuild does not drive the 3D shortcuts', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-select-item="0"]');
  await page.locator('#sidebar select[aria-label="Material"]').focus();
  // the inspector rebuilds out from under the focused control
  await page.evaluate(() => { document.querySelector('#sidebar').replaceChildren(); });
  assert.equal(await focused(page), 'BODY');
  const before = await where(page, 0);
  await page.keyboard.press('ArrowDown');
  await F.frames(page, 2);
  assert.deepEqual(await where(page, 0), before, 'the piece did not move');
  F.assertClean(page);
  await page.context().close();
});

test('closing the Start and Creator bundle dialogs returns focus to File', async () => {
  const page = await F.openApp(browser, URL);
  await F.unhideSharing(page);
  for (const item of ['#btn-new', '#btn-bundle']) {
    await page.focus('#btn-file');
    await page.keyboard.press('Enter');
    await page.locator('#file-menu').waitFor({ state: 'visible' });
    await page.locator(item).focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForFunction(() => document.activeElement?.id === 'btn-file', null, { timeout: 3000 }).catch(() => {});
    assert.equal(await focused(page), '#btn-file', `focus back on File after ${item}`);
  }
  // picking a room type closes Start too
  await page.click('#btn-file');
  await page.click('#btn-new');
  await page.waitForSelector('#start[open]');
  await page.locator('#start .rt-card[data-room]').first().focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForFunction(() => document.activeElement?.id === 'btn-file', null, { timeout: 3000 }).catch(() => {});
  assert.equal(await focused(page), '#btn-file', 'focus back on File after picking a room');
  F.assertClean(page);
  await page.context().close();
});

test('Escape on the Share popover returns focus to Share', async () => {
  const page = await F.openApp(browser, URL);
  await F.unhideSharing(page);
  await page.focus('#btn-share');
  await page.keyboard.press('Enter');
  await page.locator('#share-pop').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('#share-url').value !== '');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#share-pop').isVisible(), false);
  assert.equal(await focused(page), '#btn-share');
  F.assertClean(page);
  await page.context().close();
});

test('the Pieces drawer focuses its search box, and Escape returns to the Pieces button', async () => {
  const page = await F.openApp(browser, URL);
  await page.focus('#rail-pieces');
  await page.keyboard.press('Enter');
  await page.locator('#drawer').waitFor({ state: 'visible' });
  assert.equal(await focused(page), '#t1-piece-search');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#drawer').isVisible(), false);
  assert.equal(await focused(page), '#rail-pieces');
  // the close button too
  await page.keyboard.press('Enter');
  await page.locator('#drawer [data-action=close]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await focused(page), '#rail-pieces');
  F.assertClean(page);
  await page.context().close();
});

test('a keydown without a key gives no page error', async () => {
  const page = await F.openApp(browser, URL);
  await page.evaluate(() => { document.dispatchEvent(new Event('keydown')); document.body.dispatchEvent(new Event('keydown', { bubbles: true })); });
  await F.frames(page, 2);
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});
