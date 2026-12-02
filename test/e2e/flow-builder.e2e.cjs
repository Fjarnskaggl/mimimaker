// User journey: make your own piece in the piece builder — pick a shape,
// size it, put a picture on a face as a sticker, save it to My pieces and
// into the room — then edit it again, undo, find its sticker sheet on Make,
// and reload. Run with: npm run test:e2e
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers.cjs');
const F = require('./flow-helpers.cjs');

let URL, server, browser;
before(async () => { server = await startServer(); URL = server.url; browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

/** A picture as a file to upload: a striped PNG made by the page's own canvas. */
async function picture(page, w = 600, h = 400) {
  const url = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#c0392b' : '#f4d03f'; g.fillRect((i * w) / 8, 0, w / 8, h); }
    return c.toDataURL('image/png');
  }, [w, h]);
  return { name: 'stripes.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') };
}

test('flow: make a piece with a sticker, add it to the room, edit it, undo, make and reload', async () => {
  const page = await F.openApp(browser, URL);
  const before = (await F.kit(page)).items.length;

  // the library has a My pieces shelf that starts with "Make your own"
  await page.click('#rail-pieces');
  await page.locator('#drawer .chip', { hasText: 'My pieces' }).click();
  await page.click('#drawer [data-action=make-piece]');
  const b = page.locator('#builder');
  assert.ok(await b.isVisible(), 'the builder opens in the drawer');
  assert.equal(await b.locator('[role=tab][aria-selected=true]').innerText(), 'Shape');

  // Shape: a block, named and sized
  await b.locator('[data-shape=block]').click();
  assert.equal(await b.locator('[data-shape=block]').getAttribute('aria-pressed'), 'true');
  await b.locator('#builder-name').fill('Toy chest');
  const width = b.locator('label', { hasText: 'Width' }).locator('input');
  await width.fill('60');
  await width.dispatchEvent('change');
  assert.match(await b.locator('.builder-model').innerText(), /mm/, 'the model size is shown in mm');

  // Stickers: add a picture, put it on the front, repeat it
  await b.locator('[role=tab]', { hasText: 'Stickers' }).click();
  await b.locator('#builder-picture').setInputFiles(await picture(page));
  await b.locator('.builder-pics [data-image]').first().waitFor();
  await b.locator('.builder-net [data-face=front]').click();
  assert.match(await b.locator('.builder-net [data-face=front]').getAttribute('class'), /has-sticker/, 'the front has the sticker');
  assert.match(await b.locator('.builder-dpi').innerText(), /dpi/i, 'the sharpness meter shows');
  await b.locator('[data-fit=repeat]').click();
  assert.equal(await b.locator('[data-fit=repeat]').getAttribute('aria-pressed'), 'true');

  // Save: into the room
  await b.locator('[role=tab]', { hasText: 'Save' }).click();
  assert.ok(await b.locator('.builder-checks').isVisible(), 'the save tab lists its checks');
  await b.locator('[data-action=save-add]').click();
  let kit = await F.kit(page);
  assert.equal(kit.customPieces.length, 1);
  const cp = kit.customPieces[0];
  assert.equal(cp.label, 'Toy chest');
  assert.equal(cp.w, 60);
  assert.equal(cp.stickers.front.fit, 'repeat');
  assert.ok(kit.images[cp.stickers.front.image], 'the kit keeps the picture');
  assert.equal(kit.items.length, before + 1);
  assert.equal(kit.items.at(-1).type, cp.id);
  assert.ok(await page.evaluate(() => window.mimimaker.compiled.stickers.length) >= 1, 'it compiles with a sticker');
  assert.equal(await F.inspectorTitle(page), 'Toy chest');
  assert.ok(await page.locator('.stage svg use.sticker').count() > 0, 'the 3D view shows its sticker');

  // the shelf lists it now
  await page.click('#rail-pieces');
  await page.locator('#drawer .chip', { hasText: 'My pieces' }).click();
  assert.equal(await page.locator(`#drawer [data-piece="${cp.id}"]`).count(), 1, 'My pieces lists it');
  await page.click('#drawer [data-action=close]');

  // edit it from the inspector: taller
  await page.locator('#sidebar [data-action=edit-piece]').click();
  assert.equal(await page.locator('#builder-name').inputValue(), 'Toy chest');
  const height = page.locator('#builder label', { hasText: 'Height' }).locator('input');
  await height.fill('40');
  await height.dispatchEvent('change');
  await page.locator('#builder [role=tab]', { hasText: 'Save' }).click();
  await page.locator('#builder [data-action=save]').click();
  kit = await F.kit(page);
  assert.equal(kit.customPieces[0].h, 40);
  assert.equal(kit.items.at(-1).params.h, 40, 'the piece in the room follows the edit');

  // undo the edit, then the adding: the picture comes back with redo
  await page.click('#btn-undo');
  assert.equal((await F.kit(page)).customPieces[0].h, 25);
  await page.click('#btn-undo');
  kit = await F.kit(page);
  assert.equal(kit.items.length, before);
  assert.equal((kit.customPieces || []).length, 0);
  await page.click('#btn-redo');
  kit = await F.kit(page);
  assert.equal(kit.customPieces.length, 1);
  assert.ok(kit.images[kit.customPieces[0].stickers.front.image], 'redo brings the picture back');

  // Make has its print sheet, the sticker on it
  await page.click('[data-step=make]');
  assert.ok(await page.locator('.print-card').isVisible(), 'the print sheet is on Make');
  assert.match(await page.locator('.print-card .meta').first().innerText(), /\bS1\b/);

  // a reload keeps the piece, its picture and the item
  await page.reload();
  await page.waitForFunction(() => window.mimimaker?.compiled);
  kit = await F.kit(page);
  assert.equal(kit.customPieces[0].label, 'Toy chest');
  assert.ok(kit.images[kit.customPieces[0].stickers.front.image]);
  assert.equal(kit.items.at(-1).type, kit.customPieces[0].id);

  await F.shot(page, 'builder');
  F.assertClean(page);
  await page.context().close();
});

test('flow: a piece can be deleted from the builder, taking its copies out of the room with an undo', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('#rail-pieces');
  await page.locator('#drawer .chip', { hasText: 'My pieces' }).click();
  await page.click('#drawer [data-action=make-piece]');
  await page.locator('#builder [data-shape=flat]').click();
  await page.locator('#builder [data-placement=wall]').click();
  await page.locator('#builder [data-outline=arch]').click();
  await page.locator('#builder [role=tab]', { hasText: 'Save' }).click();
  await page.locator('#builder [data-action=save-add]').click();
  let kit = await F.kit(page);
  const n = kit.items.length;
  assert.equal(kit.customPieces[0].outline, 'arch');

  // moved from the wall to the floor: the copy in the room is placed again, on the floor
  assert.ok(kit.items.at(-1).wall, 'a wall piece starts on a wall');
  await page.locator('#sidebar [data-action=edit-piece]').click();
  await page.locator('#builder [data-placement=floor]').click();
  await page.locator('#builder [role=tab]', { hasText: 'Save' }).click();
  await page.locator('#builder [data-action=save]').click();
  kit = await F.kit(page);
  const moved = kit.items.at(-1);
  assert.equal(kit.customPieces[0].placement, 'floor');
  assert.ok(Number.isFinite(moved.x) && Number.isFinite(moved.y) && moved.wall === undefined, `placed on the floor: ${JSON.stringify(moved)}`);
  assert.ok(moved.x > 0 || moved.y > 0, 'not dropped in the corner');

  // undo while the builder is open closes it, so it can't save over the older kit
  await page.locator('#sidebar [data-action=edit-piece]').click();
  await page.click('#btn-undo');
  assert.equal(await page.locator('#builder').count(), 0, 'undo closes the builder');
  await page.click('#btn-redo');

  await page.locator('#sidebar [data-action=edit-piece]').click();
  await page.locator('#builder [role=tab]', { hasText: 'Save' }).click();
  await page.locator('#builder [data-action=delete-piece]').click();
  kit = await F.kit(page);
  assert.equal(kit.customPieces.length, 0);
  assert.equal(kit.items.length, n - 1);
  await page.click('#btn-undo');
  kit = await F.kit(page);
  assert.equal(kit.customPieces.length, 1);
  assert.equal(kit.items.length, n);
  F.assertClean(page);
  await page.context().close();
});

test('flow: trace a cutout round a picture with a see-through background and stand it in the room', async () => {
  const page = await F.openApp(browser, URL);
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#c0392b';
    g.beginPath(); g.ellipse(200, 150, 150, 110, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f4d03f'; g.fillRect(150, 110, 100, 80);
    return c.toDataURL('image/png');
  });
  await page.click('#rail-pieces');
  await page.locator('#drawer .chip', { hasText: 'My pieces' }).click();
  await page.click('#drawer [data-action=make-piece]');
  const b = page.locator('#builder');
  await b.locator('[data-shape=cutout]').click();
  assert.match(await b.locator('.builder-cutout').innerText(), /picture/i, 'a cutout asks for its picture');
  await b.locator('#builder-cutout-picture').setInputFiles({ name: 'badge.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') });
  await b.locator('.builder-cutout svg').waitFor();
  await b.locator('[data-placement=floor]').click();
  await b.locator('[data-stand=up]').click();
  await b.locator('[role=tab]', { hasText: 'Save' }).click();
  await b.locator('[data-action=save-add]').click();

  const kit = await F.kit(page);
  const cp = kit.customPieces[0];
  assert.equal(cp.shape, 'cutout');
  assert.ok(cp.trace.pts.length > 8, 'traced round the picture');
  assert.ok(kit.images[cp.image], 'the kit keeps the picture');
  assert.equal(cp.stickers.front.image, cp.image, 'the picture is its front sticker');
  // the outline is the 300 × 220 badge with a margin and a foot under it; its width sets its height
  assert.ok(cp.trace.aspect > 0.75 && cp.trace.aspect < 0.95, `outline aspect ${cp.trace.aspect}`);
  assert.equal(cp.h, undefined, 'no height of its own to stretch the picture');

  const st = await page.evaluate(() => window.mimimaker.compiled.stickers);
  assert.ok(st.some((s) => s.face === 'front' && s.crop), 'its sticker is cropped to the outline');
  assert.equal(await page.getAttribute('#checks', 'data-state'), 'ok', 'it builds cleanly');
  assert.ok(await page.locator('.stage svg use.sticker').count() > 0, 'the 3D view shows it');

  // changing how it sits traces it again; lying down it keeps its proportions too
  await page.locator('#sidebar [data-action=edit-piece]').click();
  await b.locator('[data-stand=lie]').click();
  await page.locator('.builder-cutout[data-foot=false] svg').waitFor(); // traced again, without the foot
  await b.locator('[role=tab]', { hasText: 'Save' }).click();
  await b.locator('[data-action=save]').click();
  const lying = (await F.kit(page)).customPieces[0];
  assert.equal(lying.trace.foot, false, 'no foot when it lies down');
  assert.ok(lying.trace.aspect < cp.trace.aspect, 'the foot is gone from its outline');
  // and turned into a flat, its sticker is a plain one again
  await page.locator('#sidebar [data-action=edit-piece]').click();
  await b.locator('[data-shape=flat]').click();
  await b.locator('[role=tab]', { hasText: 'Save' }).click();
  await b.locator('[data-action=save]').click();
  const flat = (await F.kit(page)).customPieces[0];
  assert.equal(flat.stickers.front.crop, undefined, 'no crop left over from the cutout');
  F.assertClean(page);
  await page.context().close();
});

test('flow: the Realistic 3D view shows stickers too', async () => {
  const page = await F.openApp(browser, URL, { webgl: true });
  const src = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#c0392b'; g.fillRect(0, 0, 64, 40); return c.toDataURL('image/png'); });
  await page.evaluate((src) => {
    const kit = window.mimimaker.kit;
    kit.images = { 'img-label': { src, w: 64, h: 40 } };
    kit.customPieces = [{ id: 'custom-teacrate', label: 'Tea crate', shape: 'block', placement: 'floor', mat: 'board', w: 40, d: 30, h: 25,
      stickers: { front: { image: 'img-label', fit: 'fill' }, top: { image: 'img-label', fit: 'repeat' } } }];
    kit.items.push({ type: 'custom-teacrate', params: { w: 40, d: 30, h: 25 }, material: 'chip15', x: 20, y: 20 });
    window.mimimaker.refresh();
  }, src);
  // (opened with Realistic 3D on)
  await page.waitForFunction(() => document.querySelector('.stage').t6viewer?.shown().stickers >= 2, null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector('.stage').t6viewer.shown().stickersReady, null, { timeout: 10000 });
  F.assertClean(page);
  await page.context().close();
});

test('flow: put a sticker on a catalogue piece, change how it fills, undo, make and reload', async () => {
  const page = await F.openApp(browser, URL);
  await page.click('#rail-pieces');
  await page.fill('#drawer input', 'Fridge');
  await page.click('.piece[data-piece="fridge"]');
  await page.click('#drawer [data-action=close]');
  const i = (await F.kit(page)).items.length - 1;
  assert.equal(await F.inspectorTitle(page), 'Fridge');

  // the piece's Stickers section: pick a face, add a picture, it goes on that face
  const sec = page.locator('#sidebar .item-stickers');
  if (!(await sec.locator('#item-sticker-face').isVisible())) await page.locator('#sidebar summary', { hasText: 'Stickers' }).click();
  const options = await sec.locator('#item-sticker-face option').allInnerTexts();
  assert.ok(options.includes('Front'), options.join(', '));
  assert.equal(await sec.locator('#item-sticker-face').getAttribute('data-view'), '', 'picking a face changes the view, not the kit');
  await sec.locator('#item-sticker-face').selectOption({ label: 'Front' });
  await sec.locator('#item-sticker-picture').setInputFiles(await picture(page, 300, 500));
  await page.waitForFunction((i) => Object.keys(window.mimimaker.kit.items[i].stickers || {}).length === 1, i);
  let kit = await F.kit(page);
  const [key] = Object.keys(kit.items[i].stickers);
  assert.equal(key, '0:front');
  assert.ok(kit.images[kit.items[i].stickers[key].image], 'the kit keeps the picture');
  assert.equal(await page.evaluate(() => window.mimimaker.compiled.stickers.length), 1);
  assert.ok(await page.locator('.stage svg use.sticker').count() > 0, 'the 3D view shows it');

  // how it fills the face
  await sec.locator('[data-fit=fit]').click();
  assert.equal((await F.kit(page)).items[i].stickers[key].fit, 'fit');
  assert.equal(await sec.locator('[data-fit=fit]').getAttribute('aria-pressed'), 'true');
  // the same picture onto another face, from the pictures the kit has
  await sec.locator('#item-sticker-face').selectOption({ label: 'Left' });
  await sec.locator('.item-sticker-pics [data-image]').first().click();
  assert.equal(Object.keys((await F.kit(page)).items[i].stickers).length, 2);
  await sec.locator('[data-action=remove-item-sticker]').click();
  assert.equal(Object.keys((await F.kit(page)).items[i].stickers).length, 1, 'taken off again');

  // undo takes off the left one, then takes the fit back; redo puts it back
  await page.click('#btn-undo');
  assert.equal(Object.keys((await F.kit(page)).items[i].stickers).length, 2, 'undo puts the left one back');
  await page.click('#btn-undo');
  await page.click('#btn-undo');
  assert.deepEqual(Object.keys((await F.kit(page)).items[i].stickers), [key]);
  assert.equal((await F.kit(page)).items[i].stickers[key].fit, 'fill');
  await page.click('#btn-redo');
  kit = await F.kit(page);
  assert.equal(kit.items[i].stickers[key].fit, 'fit');
  assert.ok(kit.images[kit.items[i].stickers[key].image], 'the picture stays through undo');

  // Make has its print sheet, the sticker on it
  await page.click('[data-step=make]');
  assert.ok(await page.locator('.print-card').isVisible(), 'the print sheet is on Make');
  assert.match(await page.locator('.print-card .meta').first().innerText(), /\bS1\b/);

  // a reload keeps the sticker and its picture
  await page.reload();
  await page.waitForFunction(() => window.mimimaker?.compiled);
  kit = await F.kit(page);
  assert.equal(kit.items[i].stickers[key].fit, 'fit');
  assert.ok(kit.images[kit.items[i].stickers[key].image]);
  assert.equal(await page.evaluate(() => window.mimimaker.compiled.stickers.length), 1);

  // taking the piece out of the room lets its picture go too
  const pic = kit.items[i].stickers[key].image;
  await page.evaluate((i) => { window.mimimaker.kit.items.splice(i, 1); window.mimimaker.refresh(); }, i);
  assert.ok(!(await F.kit(page)).images?.[pic], 'the picture goes with its piece');

  F.assertClean(page);
  await page.context().close();
});
