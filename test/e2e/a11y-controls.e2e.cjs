// Controls that say what they are: the wallpaper and floor material selects
// have names, the File menu answers the keys a menu promises, and the piece
// theme chips are toggle buttons that keep focus. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const focused = (page) => page.evaluate(() => {
  const a = document.activeElement;
  return a ? (a.id || a.textContent.trim()) : null;
});

test('the wallpaper and floor material selects have accessible names', async () => {
  const page = await F.openApp(browser, URL);
  await page.getByRole('combobox', { name: 'Wallpaper material' }).waitFor({ timeout: 5000 }).catch(() => {});
  assert.equal(await page.getByRole('combobox', { name: 'Wallpaper material' }).count(), 1);
  assert.equal(await page.getByRole('combobox', { name: 'Floor covering material' }).count(), 1);
  await page.context().close();
});

test('File menu: opens onto its first item, arrows move, Home/End jump, Escape returns to File', async () => {
  const page = await F.openApp(browser, URL);
  const items = await page.evaluate(() => [...document.querySelectorAll('#file-menu [role=menuitem]')].filter((e) => !e.hidden).map((e) => e.id || e.textContent.trim()));
  assert.ok(items.length >= 3);
  await page.focus('#btn-file');
  await page.keyboard.press('Enter');
  await page.locator('#file-menu').waitFor({ state: 'visible' });
  assert.equal(await focused(page), items[0], 'focus on the first item');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(page), items[1]);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.equal(await focused(page), items.at(-1), 'up from the first wraps to the last');
  await page.keyboard.press('Home');
  assert.equal(await focused(page), items[0]);
  await page.keyboard.press('End');
  assert.equal(await focused(page), items.at(-1));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#file-menu').isVisible(), false, 'closed');
  assert.equal(await focused(page), 'btn-file', 'focus back on File');
  assert.equal(await page.getAttribute('#btn-file', 'aria-expanded'), 'false');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});

test('File menu: "Open a file…" is reachable by keyboard and Enter opens the file picker', async () => {
  const page = await F.openApp(browser, URL);
  await page.focus('#btn-file');
  await page.keyboard.press('Enter');
  await page.locator('#file-menu').waitFor({ state: 'visible' });
  for (let i = 0; i < 6 && !/Open a file/.test(await focused(page)); i++) await page.keyboard.press('ArrowDown');
  assert.match(await focused(page), /Open a file/);
  // start listening first: Playwright turns file-chooser interception on asynchronously
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  await page.keyboard.press('Enter');
  assert.ok(await chooser, 'the file picker opened');
  await page.context().close();
});

test('File menu: Tab leaves and closes it', async () => {
  const page = await F.openApp(browser, URL);
  await page.focus('#btn-file');
  await page.keyboard.press('Enter');
  await page.locator('#file-menu').waitFor({ state: 'visible' });
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#file-menu').isVisible(), false);
  await page.context().close();
});

test('piece theme chips are pressed toggle buttons, and keep focus when picked by keyboard', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('#rail-pieces'); // the library lives in the piece drawer
  const chips = page.locator('.library .chips');
  await chips.waitFor();
  assert.equal(await chips.locator('[role=tab]').count(), 0, 'no tabs without tab panels');
  assert.equal(await chips.getAttribute('role'), 'group');
  const buttons = chips.locator('button');
  assert.ok(await buttons.count() >= 2);
  assert.equal(await chips.locator('button[aria-pressed=true]').count(), 1, 'one theme pressed');
  const second = await buttons.nth(1).textContent();
  await buttons.nth(1).focus();
  await page.keyboard.press('Enter');
  assert.equal(await chips.locator('button[aria-pressed=true]').textContent(), second);
  assert.equal(await focused(page), second.trim(), 'focus stays on the chip just picked');
  assert.deepEqual(page.problems(), []);
  await page.context().close();
});
