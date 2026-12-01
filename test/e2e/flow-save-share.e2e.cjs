// User journey: change a design (with a custom piece and its sticker
// pictures), then get it back: a reload, and the exported project zip opened
// in a fresh browser three ways: as the zip, as its unzipped folder, and as
// the folder zipped again by the computer. Each must show the same room, not
// just hold the same data. Sharing is on hold, so there is no Share button;
// share links people already have still open.
// Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const STAGE = '.stage';
/** The room as a person sees it: the 3D view with nothing hovered or picked. */
async function roomPicture(page) {
  await page.click('[data-step=design]');
  await page.click('[data-view="3d"]');
  await page.mouse.move(1, 1);
  const back = page.locator('#sidebar [data-action=back]');
  if (await back.count()) await back.click();
  return F.settled(page, STAGE);
}
const designOf = (k) => ({ name: k.name, room: k.room, items: k.items, openings: k.openings, lighting: k.lighting, customPieces: k.customPieces, images: k.images });

// a 4×4 red PNG, for a sticker
const RED = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC';

test('flow: sharing is on hold: no Share button, and the File menu exports and opens a project', async () => {
  const page = await F.openApp(browser, URL);
  assert.equal(await page.locator('#btn-share').isVisible(), false, 'no Share button');
  await page.click('#btn-file');
  const menu = await page.locator('#file-menu').innerText();
  assert.match(menu, /Export project/);
  assert.match(menu, /Open a file/);
  assert.match(menu, /Open a folder/);
  assert.doesNotMatch(menu, /Creator bundle|Submit to the gallery|Share/);
  F.assertClean(page);
  await page.context().close();
});

test('flow: a changed design with pictures survives a reload and an exported zip, opened as a zip, a folder and a re-zipped folder', async () => {
  const page = await F.openApp(browser, URL);

  // change it the way a person would
  await page.locator('#kit-name').fill('Flow Test Studio');
  await page.click('#rail-pieces');
  await page.click('.piece[data-piece="table"]');
  await page.click('#drawer [data-action=close]');
  await page.click('[data-view=plan]');
  const n = (await F.kit(page)).items.length - 1;
  await page.click(`.plan-item[data-index="${n}"]`);
  await page.keyboard.press('r');
  await page.keyboard.press('Shift+ArrowDown');
  await page.click('[data-step=light]');
  await page.locator('#sidebar details.section', { has: page.locator('summary', { hasText: 'Lights' }) }).locator('button', { hasText: /^Wall$/ }).click();
  // a custom piece with a sticker picture, as the piece builder makes one
  await page.evaluate(async (src) => {
    const { newCustomPiece } = await import('./src/pieces/custom.js');
    const k = window.mimimaker.kit;
    const cp = newCustomPiece('block', { label: 'Red crate' });
    cp.stickers.front = { image: 'img-red', fit: 'fill', zoom: 1, x: 0.5, y: 0.5 };
    k.images = { ...(k.images || {}), 'img-red': { src, w: 4, h: 4 } };
    k.customPieces = [...(k.customPieces || []), cp];
    window.mimimaker.refresh();
  }, RED);
  await page.waitForTimeout(300);
  const want = designOf(await F.kit(page));
  assert.ok(want.images['img-red'], 'the picture is in the design');
  const picture = await roomPicture(page);

  // 1. reload: the same room comes back, drawn the same
  await page.reload();
  await F.ready(page);
  assert.equal(await page.locator('#kit-name').inputValue(), 'Flow Test Studio');
  assert.deepEqual(designOf(await F.kit(page)), want, 'reload keeps the design');
  assert.ok(F.looksSame(await roomPicture(page), picture), 'reload shows the same room');

  // 2. Export project: one zip, a folder with kit.json and the picture as a file
  await page.click('#btn-file');
  const saved = await F.download(page, () => page.click('#btn-save'));
  assert.equal(saved.name, 'flow-test-studio.zip');
  const names = F.zipNames(saved.body);
  assert.ok(names.includes('flow-test-studio/kit.json'), names.join(', '));
  assert.ok(names.includes('flow-test-studio/pictures/img-red.png'), names.join(', '));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-'));
  const zip = path.join(dir, saved.name);
  fs.writeFileSync(zip, saved.body);
  // the person unzips it, and zips the folder up again (compressed, as computers do)
  const unzipped = path.join(dir, 'unzipped');
  fs.mkdirSync(unzipped);
  execFileSync('python3', ['-c', 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', zip, unzipped]);
  const rezipped = path.join(dir, 'again.zip');
  execFileSync('python3', ['-c', `import sys,zipfile,os
z=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED)
for r,_,fs in os.walk(sys.argv[1]):
  for f in fs: p=os.path.join(r,f); z.write(p, os.path.relpath(p, sys.argv[1]))
z.close()`, unzipped, rezipped]);

  const ways = [
    ['the zip', (p) => p.setInputFiles('#file-open', zip)],
    ['the unzipped folder', (p) => p.setInputFiles('#folder-open', path.join(unzipped, 'flow-test-studio'))],
    ['the folder zipped again', (p) => p.setInputFiles('#file-open', rezipped)],
  ];
  for (const [how, openIt] of ways) {
    const other = await F.openApp(browser, URL);
    assert.notEqual((await F.kit(other)).name, 'Flow Test Studio');
    await other.click('#btn-file');
    await openIt(other);
    await other.waitForFunction(() => window.mimimaker.kit.name === 'Flow Test Studio', null, { timeout: 10000 });
    assert.equal(await other.locator('#kit-name').inputValue(), 'Flow Test Studio', `the header shows the kit opened from ${how}`);
    assert.deepEqual(designOf(await F.kit(other)), want, `${how} opens the same design, picture included`);
    assert.ok(F.looksSame(await roomPicture(other), picture), `${how} shows the same room`);
    F.assertClean(other, `opening ${how}`);
    await other.context().close();
  }
  fs.rmSync(dir, { recursive: true, force: true });

  F.assertClean(page);
  await page.context().close();
});

test('flow: opening a share link keeps your own design one Undo away, also when pasted into an open tab', async () => {
  const page = await F.openApp(browser, URL);
  // a link to someone else's design (made by the hidden Share code: links already out there still open)
  await page.locator('#kit-name').fill('Their room');
  await F.unhideSharing(page);
  await page.click('#btn-share');
  await page.waitForFunction(() => document.querySelector('#share-url').value.includes('#kit='), null, { timeout: 5000 });
  const link = await page.locator('#share-url').inputValue();
  await page.click('#share-close');
  // our own design, saved in this browser
  await page.locator('#kit-name').fill('My own room');
  await page.waitForTimeout(500);

  // 1. open the link in this browser: ours must not be gone for good
  await page.goto('about:blank');
  await page.goto(link);
  await F.ready(page);
  assert.equal((await F.kit(page)).name, 'Their room', 'the link opens their design');
  const back = page.locator('.mm-toast button', { hasText: 'Back to mine' });
  await back.waitFor({ timeout: 3000 });
  await back.click();
  await page.waitForFunction(() => window.mimimaker.kit.name === 'My own room');
  assert.equal(await page.locator('#kit-name').inputValue(), 'My own room', 'the header shows ours again');
  await page.reload();
  await F.ready(page);
  assert.equal((await F.kit(page)).name, 'My own room', 'ours is the saved design again');

  // 2. paste the link into the tab that already has the studio open
  await page.evaluate((h) => { location.hash = h; }, new globalThis.URL(link).hash);
  await page.waitForFunction(() => window.mimimaker.kit.name === 'Their room', null, { timeout: 5000 });
  assert.equal(await page.locator('#kit-name').inputValue(), 'Their room', 'the pasted link opens in place');
  assert.equal(await page.evaluate(() => location.hash), '', 'the link’s hash is cleared');
  await page.click('#btn-undo');
  await page.waitForFunction(() => window.mimimaker.kit.name === 'My own room');
  F.assertClean(page);
  await page.context().close();
});
