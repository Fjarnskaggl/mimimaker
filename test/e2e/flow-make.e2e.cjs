// User journey: set up materials, use one in the design, then make the kit:
// sheets, machine, cut files, print-then-cut, hand-cut and the all-machines
// zip. Every step checks the screen answers. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const meter = (page, label) => page.locator('#make-meter div', { hasText: label }).locator('b').innerText();

test('flow: add a material, price it, build the walls from it, and see the sheets and cost follow', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-step=make]');
  await page.locator('details.more summary', { hasText: 'Materials' }).click();
  const lib = page.locator('.mat-library');
  const rows = lib.locator('.mat-row:not(.mat-head)');
  const n = await rows.count();

  // add one and name it: the row appears and keeps its name
  await F.expectRedraw(page, '.mat-library', () => lib.locator('button', { hasText: 'Add material' }).click(), 'Add material');
  assert.equal(await rows.count(), n + 1);
  const name = rows.last().locator('input[aria-label="Material name"]');
  await name.fill('Walnut veneer');
  await name.press('Enter');
  const id = await rows.last().getAttribute('data-material');
  assert.ok(id, 'the new row names its material');
  assert.equal((await F.kit(page)).materials.find((m) => m.id === id)?.name, 'Walnut veneer');

  // Design: the room's wall material picker offers it; use it for the walls
  await page.click('[data-step=design]');
  const wallSelect = page.locator('#sidebar label', { hasText: 'Structure board' }).locator('select');
  assert.equal(await wallSelect.locator(`option[value="${id}"]`).count(), 1, 'the walls picker offers the new material');
  await wallSelect.selectOption(id);
  const used = await page.evaluate((m) => window.mimimaker.compiled.sheets.some((s) => s.material.id === m), id);
  assert.ok(used, 'some sheets are now cut from it');

  // Make: a sheet card for it, and a price changes the material cost shown
  await page.click('[data-step=make]');
  assert.ok(await page.locator('.sheet-card header strong', { hasText: 'Walnut veneer' }).count() > 0, 'its sheet is on Make');
  const cost = await meter(page, 'Material');
  const libRow = page.locator(`.mat-row[data-material="${id}"]`);
  if (!(await libRow.isVisible())) await page.locator('details.more summary', { hasText: 'Materials' }).click();
  const price = libRow.locator('input[aria-label$="price per sheet"]');
  await F.expectRedraw(page, '#make-meter', async () => { await price.fill('9'); await price.dispatchEvent('change'); }, 'pricing the new material');
  assert.notEqual(await meter(page, 'Material'), cost, 'the cost follows the price');

  // undo all the way back to before the walls changed: the sheet goes away
  await page.click('[data-step=design]');
  for (let i = 0; i < 4 && await page.evaluate((m) => window.mimimaker.compiled.sheets.some((s) => s.material.id === m), id); i++) await page.click('#btn-undo');
  await page.click('[data-step=make]');
  assert.equal(await page.locator('.sheet-card header strong', { hasText: 'Walnut veneer' }).count(), 0, 'undo takes the sheet back off Make');

  await F.shot(page, 'materials');
  F.assertClean(page);
  await page.context().close();
});

test('flow: make the kit for each machine and download every kind of export', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-step=make]');
  assert.ok(await page.locator('.sheet-card').count() > 0, 'sheets are laid out');
  assert.ok(await page.locator('.sheet-card svg').first().isVisible(), 'each sheet has a preview');
  assert.equal(await page.getAttribute('#checks', 'data-state'), 'ok');

  // switch machine: the sheet cards redraw for it
  const machine = page.locator('label', { hasText: 'Cutting machine' }).locator('select');
  await F.expectRedraw(page, '#make-sheets', () => machine.selectOption({ label: 'Laser cutter (generic)' }), 'choosing a laser');
  assert.match(await page.locator('.sheet-card').first().innerText(), /laser|power|speed/i, 'laser settings on the sheet card');
  const laserZip = await F.download(page, () => page.click('#btn-zip'));
  const laserFiles = F.zipNames(laserZip.body);
  assert.ok(laserFiles.some((f) => f.endsWith('.dxf')), 'a laser gets DXF files');
  await machine.selectOption({ index: 0 });

  // the kit zip: cut files, the guide, the design itself
  const zip = await F.download(page, () => page.click('#btn-zip'));
  assert.match(zip.name, /\.zip$/);
  const files = F.zipNames(zip.body);
  for (const want of ['assembly-guide.html', 'kit.json', 'README.txt']) assert.ok(files.includes(want), `zip has ${want}`);
  assert.ok(files.some((f) => f.endsWith('.svg')), 'zip has cut files');
  assert.ok(files.some((f) => f.startsWith('print-then-cut/')), 'zip has the print-then-cut sheets');

  // per-sheet download from a card
  const sheet = await F.download(page, () => page.locator('.sheet-card').first().locator('header button').first().click());
  assert.match(sheet.name, /\.(svg|dxf|zip)$/);
  assert.match(sheet.body.toString('utf8', 0, 200), /<svg|<\?xml|SECTION|PK/);

  // print-then-cut and hand-cut buttons
  const pc = await F.download(page, () => page.locator('.page-head #btn-printcut').click());
  assert.match(pc.name, /-print-then-cut\.zip$/);
  assert.ok(F.zipNames(pc.body).some((f) => f.endsWith('.pdf')), 'print-then-cut has a PDF to print');
  const hc = await F.download(page, () => page.locator('.page-head #btn-handcut').click());
  assert.match(hc.name, /\.pdf$|\.zip$/);
  assert.equal(hc.body.toString('latin1', 0, 4) === '%PDF' || hc.body.toString('latin1', 0, 2) === 'PK', true, 'hand-cut file is a PDF (or a zip of them)');

  // all machines: one zip with every machine's files and a file list
  await page.locator('label', { hasText: 'All machines' }).locator('input[type=checkbox]').check();
  const all = await F.download(page, () => page.click('#btn-zip'));
  const allFiles = F.zipNames(all.body);
  for (const m of ['maker', 'joy', 'cameo', 'laser']) assert.ok(allFiles.some((f) => f.startsWith(`cut-files/${m}/`)), `all-machines zip has ${m}`);

  await F.shot(page, 'make');
  F.assertClean(page);
  await page.context().close();
});

test('flow: find a part by its code: the sheet letter, the preview, the Build step and the guide agree', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-step=make]');
  const cards = page.locator('.sheet-card');
  const n = await cards.count();
  assert.ok(n > 1, 'several sheets');
  // each card leads with its sheet letter, A, B, C, … in order
  const letters = await cards.locator('header .sheet-letter-tag').allInnerTexts();
  assert.deepEqual(letters, Array.from({ length: n }, (_, i) => 'ABCDEFGHJKLMNPQRTUVWXY'[i])); // no I, O, S, Z: a pen draws them like 1, 0, 5, 2
  // the parts on a sheet are labelled with its letter (F1, F2, …) in the preview, and hovering names them
  let k = 0;
  while (k < n && await cards.nth(k).locator('svg g.part').count() < 2) k++;
  assert.ok(k < n, 'a sheet with several parts');
  const L = letters[k], card = cards.nth(k);
  assert.match(await card.locator('.meta').innerText(), new RegExp(`parts: ${L}1 ${L}2`));
  const part = card.locator('svg g.part').first();
  const code = (await part.locator('text').textContent()).trim();
  assert.match(code, new RegExp(`^${L}\\d+$`));
  assert.match(await part.locator('title').textContent(), new RegExp(`^${code} `));
  const id = Number(await part.getAttribute('data-part'));

  // Build: the step that uses that part lists it by the same code
  await page.click('[data-step=build]');
  const nums = await page.locator('.t4-parts .num').allInnerTexts();
  assert.ok(nums.length && nums.every((t) => /^[A-Z]+\d+$/.test(t)), `codes in Build: ${nums.join(' ')}`);
  const steps = await page.evaluate(async () => {
    const { buildSteps } = await import('/src/build/steps.js');
    return buildSteps(window.mimimaker.kit, window.mimimaker.compiled).map((s) => ({ parts: s.parts, text: s.text.join(' ') }));
  });
  const step = steps.find((s) => s.parts.includes(id));
  assert.ok(step, `part ${code} is in a step`);
  assert.doesNotMatch(steps.map((s) => s.text).join(' '), /(^|[^&\w])#\d+\b/, 'no #ids left in the steps');

  // the downloaded guide names it by code too
  const guide = await page.evaluate(async () => {
    const { guideHTML } = await import('/src/guide.js');
    return guideHTML(window.mimimaker.kit, window.mimimaker.compiled);
  });
  assert.ok(guide.includes(code), `the guide mentions ${code}`);
  assert.ok(guide.includes(`class="sheet-letter-tag">${L}<`), 'the guide tags the sheet');
  F.assertClean(page);
  await page.context().close();
});

// piece builder: a kit with a custom piece whose faces carry pictures
const LABEL_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAoAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD1HWdU1n/hJl0rRV07/jzF0zXYf++VIBU/Tt60f8Vn/wBS9/5Go/5qZ/3CP/a1dPXjpXPXnNU1FKK2OY/4rP8A6l7/AMjUf8Vn/wBS9/5Grp6+Vvih8QL7xVqtzbWty8WhRsY4YY2ZVnUNkSSA4ySQCAR8vHfJNRhzdTP2/wDdX3H0F/xWf/Uvf+RqP+Kz/wCpe/8AI1fM/gXxrqvhDUY5rKV5bIsTNZO5EUoOATj+FsAYYDPA6jIP1xYXcF/Y295aP5ltcRrNE+CNyMMg4PI4I605U+XqHt/7q+45/wD4rP8A6l7/AMjUaPqms/8ACTNpWtLp3/HmbpWtA/8AfCgEsfr29K6euY/5qZ/3CP8A2tUNWNITVRSTitg/5qZ/3CP/AGtXT1zH/NTP+4R/7Wrp6cepnX+z6IK+QPiH4Ru/CGvy2k8bmykZns5ydwljzxk4HzAEBhgc+xBP1/UF9Z21/avbX1vDc2z43xTIHRsHIyDweQD+FXGXKYHxr4Y8P6h4m1iHTdJh8yeTlmPCRoOrueyjP8gMkgV9jaRYxaXpVlp9uztDaQpAjOQWKqoUE4xzgUabptjpcDQaZZW1nCzbzHbxLGpbAGcKBzgDn2q3TlLmAK5j/mpn/cI/9rV09cx/zUz/ALhH/tas5G9D7Xow1nS9Z/4SZdV0VtO/48xast2X/vliQFH07+tH/FZ/9S9/5Gooo5Q9u7JNJ28g/wCKz/6l7/yNR/xWf/Uvf+RqKKOUPb/3V9wf8Vn/ANS9/wCRqP8Ais/+pe/8jUUUcoe3/ur7g/4rP/qXv/I1Gj6XrP8AwkzarrTad/x5m1VbQv8A3wwJDD69/SiijlD27s0klfyP/9k=';
async function addStickeredCrate(page) {
  await page.evaluate((src) => {
    const kit = window.mimimaker.kit;
    const id = 'custom-teacrate';
    kit.images = { 'img-label': { src, w: 64, h: 40 } };
    kit.customPieces = [{ id, label: 'Tea crate', shape: 'block', placement: 'floor', mat: 'board', w: 40, d: 30, h: 25,
      stickers: { front: { image: 'img-label', fit: 'fill' }, top: { image: 'img-label', fit: 'fit' } } }];
    kit.items.push({ type: id, params: { w: 40, d: 30, h: 25 }, material: 'chip15', x: 20, y: 20 });
    window.mimimaker.refresh();
  }, LABEL_JPEG);
}

test('flow: the print sheet leads Make with everything printed, stickers too, and downloads it', async () => {
  const page = await F.openApp(browser, URL);
  await addStickeredCrate(page);
  await page.click('[data-step=make]');
  const card = page.locator('.print-card');
  await card.waitFor();
  assert.equal(await page.locator('#make-sheets > *').first().getAttribute('class'), 'print-card', 'the print sheet leads the grid');
  const L = await page.evaluate(() => window.mimimaker.compiled.printLetter);
  assert.equal(await card.locator('.sheet-letter-tag').innerText(), L, 'tagged with the letter after the cut sheets');
  const meta = await card.locator('.meta').first().innerText();
  for (const code of ['S1', 'S2', `${L}1`]) assert.match(meta, new RegExp(`\\b${code}\\b`), `${code} listed`);
  assert.match(meta, /sticker pages go on sticker paper/);
  assert.ok(await card.locator(`.print-preview [data-code="${L}1"]`).count(), 'the first page shows the book spines with their code');

  // switch the paper: the card says so, and the kit remembers it (an undo step)
  await F.expectRedraw(page, '.print-card', () => card.locator('button', { hasText: 'US Letter' }).click(), 'choosing Letter');
  assert.equal(await page.locator('.print-card .chip[aria-pressed=true]').innerText(), 'US Letter');
  assert.equal((await F.kit(page)).stickerPaper, 'letter');

  const pdf = await F.download(page, () => page.locator('.print-card [data-download=prints-pdf]').click());
  assert.match(pdf.name, /print-sheet-letter\.pdf$/);
  const text = pdf.body.toString('latin1');
  assert.ok(text.startsWith('%PDF') && text.includes('/DCTDecode'), 'a PDF with the sticker pictures in it');
  const ptc = await F.download(page, () => page.locator('.print-card [data-download=prints-printcut]').click());
  assert.match(ptc.name, /print-then-cut\.zip$/);
  assert.ok(F.zipNames(ptc.body).includes('print-then-cut-1.svg'), 'Design Space pages');
  assert.ok(F.zipNames(ptc.body).some((n) => /^print-then-cut-\d+\.png$/.test(n)), 'the sticker page as a PNG too');

  const zip = await F.download(page, () => page.click('#btn-zip'));
  const names = F.zipNames(zip.body);
  assert.ok(names.some((n) => /^prints\/print-then-cut-\d+\.png$/.test(n)), 'the sticker page as a PNG in the zip');
  for (const n of ['prints/print-sheet-letter.pdf', 'prints/print-then-cut-1.svg', 'prints/README.txt', 'stickers/stickers-letter.pdf', 'stickers/print-then-cut-1.png', 'stickers/README.txt']) assert.ok(names.includes(n), `${n} in ${names.join(', ')}`);

  // Build: the crate's steps say to stick them on first
  await page.click('[data-step=build]');
  const steps = await page.evaluate(() => window.mimimaker.compiled.groups.find((g) => g.title === 'Tea crate').steps.join('\n'));
  assert.match(steps, /Stick on the stickers while the parts are flat: S1 \(front\) on [A-Z]+\d+/);
  assert.ok((await page.content()).includes('Add the book spines'), 'Build has the book spines step');
  await F.shot(page, 'print-sheet-make');
  F.assertClean(page);
  await page.context().close();
});

test('flow: print a card piece in a pattern: the inspector offers it, the print sheet and 3D carry it, Undo takes it back', async () => {
  const page = await F.openApp(browser, URL);
  const i = await page.evaluate(() => window.mimimaker.kit.items.findIndex((it) => it.type === 'nightstand'));
  await page.click('[data-view=plan]');
  await page.click(`.plan-item[data-index="${i}"]`);
  assert.match(await F.inspectorTitle(page), /nightstand/i);
  const pick = page.locator('#sidebar label', { hasText: 'Printed pattern' }).locator('select');
  assert.equal(await pick.inputValue(), '', 'plain card to start');
  await pick.selectOption('wallpaper-stripes');
  assert.equal((await F.kit(page)).items[i].pattern, 'wallpaper-stripes');
  const net = await page.evaluate(() => window.mimimaker.compiled.parts.find((p) => p.printLook)?.code);
  assert.ok(net, 'its net is printed');
  assert.ok(await page.evaluate(() => window.mimimaker.compiled.faces3d.some((f) => f.printLook?.id === 'wallpaper-stripes')), 'the 3D view wears it');

  await page.click('[data-step=make]');
  await page.locator('.print-card').waitFor();
  assert.match(await page.locator('.print-card .meta').first().innerText(), new RegExp(`\\b${net}\\b`), 'on the print sheet');

  await page.click('#btn-undo');
  assert.equal((await F.kit(page)).items[i].pattern, undefined, 'undo takes it back');
  assert.ok(!(await page.evaluate(() => window.mimimaker.compiled.parts.some((p) => p.printLook))));
  F.assertClean(page);
  await page.context().close();
});

test('a board piece offers no printed pattern (only card prints)', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('[data-view=plan]');
  await page.click('.plan-item[data-index="0"]');
  assert.match(await F.inspectorTitle(page), /bookshelf/i);
  assert.equal(await page.locator('#sidebar label', { hasText: 'Printed pattern' }).count(), 0);
  await page.context().close();
});
