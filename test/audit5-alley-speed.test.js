// Audit 5: the alley at its 2000 cm maximum took 2–5 s per edit. Most of it
// was the thin-strip check testing "which side is material?" for every one of
// 100 000+ window edges, label placement measuring every point against every
// edge, and every part's outline written out as text for a cache key. Counts
// work instead of timing it, so a slow runner can't hide a regression.
// Written before the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultKit } from '../src/catalog.js';
import { compileKit } from '../src/kit.js';
import { narrowestStrip, shapeKey, rectPoly } from '../src/geometry.js';
import { labelAnchor, labelWork } from '../src/labels.js';

const alley = (seed) => compileKit({ ...defaultKit(), shell: { type: 'alley', gap: { w: 2000, h: 2000, d: 2000 }, clearance: 2, params: { seed } } });
const big = alley(3).parts.filter((p) => p.polys.length > 1000);

test('the 2000 cm alley has facades with tens of thousands of edges', () => {
  assert.ok(big.length >= 4, `${big.length} big parts`);
  assert.ok(big.some((p) => p.polys.reduce((n, l) => n + l.length, 0) > 50000));
});

test('the thin-strip check tests "which side is material" once per window, not once per edge', () => {
  for (const p of big) {
    const st = {};
    narrowestStrip(p.polys, st);
    assert.ok(st.insideSteps < 25 * st.edges, `${p.name}: ${(st.insideSteps / st.edges).toFixed(1)} inside steps per edge`);
  }
});

test('placing a big part\'s number looks only at the edges near each spot', () => {
  for (const p of big) {
    const n = p.polys.reduce((k, l) => k + l.length, 0);
    labelWork.edgeTests = 0;
    labelAnchor(p);
    assert.ok(labelWork.edgeTests < 25 * n, `${p.name}: ${(labelWork.edgeTests / n).toFixed(1)} edge tests per edge`);
  }
});

test('shapeKey: equal outlines share a key, any change gives a new one', () => {
  const a = [rectPoly(0, 0, 10, 5), rectPoly(2, 2, 1, 1)];
  assert.equal(shapeKey(a), shapeKey(structuredClone(a)));
  assert.notEqual(shapeKey(a), shapeKey([rectPoly(0, 0, 10, 5)]));
  assert.notEqual(shapeKey(a), shapeKey([rectPoly(0, 0, 10, 5), rectPoly(2, 2, 1, 1.001)]));
  assert.notEqual(shapeKey([rectPoly(0, 0, 10, 5)]), shapeKey([rectPoly(0, 0, 5, 10)]));
  assert.ok(shapeKey(big[0].polys).length < 64, 'a short key, even for a facade');
});
