// Keyboard focus survives the Make step's Materials library rebuilds. Renaming
// a material, Duplicate, Settings, Reset and Delete all rebuild the library's
// rows; none of it may drop focus onto <body>, where the 3D view's shortcuts
// would take the next key. Run with: npm run test:e2e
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
  return `${a.tagName}${a.getAttribute('aria-label') ? `[${a.getAttribute('aria-label')}]` : ''}:${a.title || a.textContent.trim().slice(0, 30)}`;
});
/** The material id of the row (or settings panel) holding focus, if any. */
const focusedMaterial = (page) => page.evaluate(() => document.activeElement?.closest('[data-material]')?.dataset.material ?? null);
const inLibrary = (page) => page.evaluate(() => !!document.activeElement?.closest('.mat-library, details.more'));

async function openLibrary(page) {
  await page.click('[data-step=make]');
  await page.locator('details.more summary', { hasText: 'Materials' }).click();
  const lib = page.locator('.mat-library');
  await lib.waitFor({ state: 'visible' });
  return lib;
}
const rowsOf = (lib) => lib.locator('.mat-row:not(.mat-head)');

/** Focus a control, press Enter, and give the app two frames to settle. */
async function enterOn(page, locator) {
  await locator.focus();
  await page.keyboard.press('Enter');
  await F.frames(page, 2);
}

test('renaming a material with Enter keeps focus on its name field', async () => {
  const page = await F.openApp(browser, URL);
  const lib = await openLibrary(page);
  const row = rowsOf(lib).nth(1);
  const id = await row.getAttribute('data-material');
  const name = row.locator('input[aria-label="Material name"]');
  await name.focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Birch offcut');
  await page.keyboard.press('Enter');
  await F.frames(page, 2);
  assert.equal((await F.kit(page)).materials.find((m) => m.id === id)?.name, 'Birch offcut', 'the name changed');
  assert.notEqual(await focused(page), 'BODY', 'focus is not on body');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Material name', 'focus is on a name field');
  assert.equal(await focusedMaterial(page), id, 'on that material\'s name field');
  assert.equal(await page.evaluate(() => document.activeElement.value), 'Birch offcut');
  F.assertClean(page);
  await page.context().close();
});

test('Enter on Duplicate, Settings, Delete and Reset never leaves focus on body', async () => {
  const page = await F.openApp(browser, URL);
  const lib = await openLibrary(page);
  const rows = rowsOf(lib);
  const start = await rows.count();
  const first = await rows.first().getAttribute('data-material');

  // Duplicate: focus back on the original's Duplicate button
  await enterOn(page, rows.first().locator('button[title^="Duplicate"]'));
  assert.equal(await rows.count(), start + 1, 'a copy was added');
  assert.notEqual(await focused(page), 'BODY', 'Duplicate leaves focus off body');
  assert.match(await focused(page), /Duplicate/, 'focus back on Duplicate');
  assert.equal(await focusedMaterial(page), first, 'on the original\'s Duplicate button');

  // Settings opens and closes the machine settings, focus stays on the toggle
  await enterOn(page, rows.first().locator('button[title^="Machine settings"]'));
  assert.equal(await lib.locator(`.mat-settings[data-material="${first}"]`).count(), 1, 'the settings opened');
  assert.match(await focused(page), /Machine settings/, 'focus on Settings after opening');
  assert.equal(await focusedMaterial(page), first);
  await page.keyboard.press('Enter');
  await F.frames(page, 2);
  assert.equal(await lib.locator(`.mat-settings[data-material="${first}"]`).count(), 0, 'the settings closed');
  assert.match(await focused(page), /Machine settings/, 'focus on Settings after closing');

  // Delete the copy (no part uses it): focus on a neighbouring material, never body
  const copy = rows.nth(1);
  const copyId = await copy.getAttribute('data-material');
  await enterOn(page, copy.locator('button[title^="Delete"]'));
  assert.equal(await rows.count(), start, 'the copy was deleted');
  assert.ok(!(await F.kit(page)).materials.some((m) => m.id === copyId));
  assert.notEqual(await focused(page), 'BODY', 'Delete leaves focus off body');
  assert.ok(await inLibrary(page), `focus stays in the library (on ${await focused(page)})`);
  const near = await focusedMaterial(page);
  assert.ok(near && near !== copyId, 'focus is on a neighbouring material');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Material name', 'on its name field');

  // Reset materials
  await enterOn(page, lib.locator('button', { hasText: 'Reset materials' }));
  assert.notEqual(await focused(page), 'BODY', 'Reset leaves focus off body');
  assert.match(await focused(page), /Reset materials/, 'focus back on Reset materials');
  F.assertClean(page);
  await page.context().close();
});

test('deleting the last row moves focus to the row above it', async () => {
  const page = await F.openApp(browser, URL);
  const lib = await openLibrary(page);
  const rows = rowsOf(lib);
  await enterOn(page, lib.locator('button', { hasText: 'Add material' }));
  assert.match(await focused(page), /Add material/, 'focus back on Add material');
  const n = await rows.count();
  const above = await rows.nth(n - 2).getAttribute('data-material');
  await enterOn(page, rows.last().locator('button[title^="Delete"]'));
  assert.equal(await rows.count(), n - 1);
  assert.equal(await focusedMaterial(page), above, 'focus on the material above');
  F.assertClean(page);
  await page.context().close();
});
