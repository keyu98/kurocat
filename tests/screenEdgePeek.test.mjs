import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/screenEdgePeek.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { placeCatAtEdge, fitBoundsToViewport } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`
);

const edges = ['left', 'right', 'top', 'bottom'];
const head = [0.32, 0.26, 0.68, 0.60];
const headwear = [0.24, 0.10, 0.78, 0.56];
const width = 420;
const height = 440;

test('places Hachiware naturally on all four screen edges with grips on the bezel', () => {
  for (const edge of edges) {
    const frame = placeCatAtEdge(edge, head, width, height, 0.5, { hachiware: true, headwear });
    assert.ok(frame, `${edge} frame exists`);
    const horizontal = edge === 'left' || edge === 'right';
    for (const paw of frame.paws) {
      if (horizontal) assert.equal(paw.x, edge === 'left' ? 0 : width);
      else assert.equal(paw.y, edge === 'top' ? 0 : height);
    }
    if (horizontal) {
      assert.equal(frame.paws.length, 2);
      assert.ok(frame.paws[0].y < height / 2 && frame.paws[1].y > height / 2, `${edge} grips straddle the face`);
      const margin = width * (head[2] - head[0]) * 0.08;
      const headWidth = Math.ceil(head[2] * width + margin) - Math.floor(head[0] * width - margin);
      assert.ok(Math.abs((frame.paws[1].y - frame.paws[0].y) - headWidth * 0.66) < 1e-9);
    }
    for (const value of frame.hitBounds) assert.ok(value >= 0 && value <= 1);
    assert.ok(frame.hitBounds[2] > frame.hitBounds[0] && frame.hitBounds[3] > frame.hitBounds[1]);
  }
});

test('expands the crop for headwear without moving the bare-head chin anchor', () => {
  for (const edge of edges) {
    const bare = placeCatAtEdge(edge, head, width, height, 0.5, { hachiware: true });
    const dressed = placeCatAtEdge(edge, head, width, height, 0.5, { hachiware: true, headwear });
    assert.ok(dressed);
    assert.ok(dressed.crop[0][1] < bare.crop[0][1], `${edge} crop extends above the hat`);
    assert.ok(dressed.crop[0][0] <= bare.crop[0][0] && dressed.crop[1][0] >= bare.crop[1][0]);
    for (const [x, y] of [[0.5, 0.5], [0.2, 0.4], [0.8, 0.7]]) {
      const expected = bare.sourceNdc(x, y);
      const actual = dressed.sourceNdc(x, y);
      assert.ok(Math.hypot(expected[0] - actual[0], expected[1] - actual[1]) < 1e-9);
    }
  }
});

test('keeps the 56-degree crop for non-Hachiware rigs and rejects degenerate bounds', () => {
  const other = placeCatAtEdge('left', head, width, height, 0.5);
  const hachi = placeCatAtEdge('left', head, width, height, 0.5, { hachiware: true });
  assert.ok(other && hachi);
  assert.notDeepEqual(other.transform, hachi.transform);
  assert.ok(hachi.paws[0].y < other.paws[0].y);
  assert.equal(placeCatAtEdge('top', [0.4, 0.5, 0.4, 0.6], width, height, 0.5), null);
  assert.equal(placeCatAtEdge('bottom', [0.3, 0.8, 0.7, 0.4], width, height, 0.5), null);
});

test('fits overflowing headwear into the camera viewport without shrinking when it already fits', () => {
  const padX = 0.04, padY = 0.05;
  assert.deepEqual(fitBoundsToViewport([0.25, 0.06, 0.75, 0.6], padX, padY), { zoom: 1, x: 0, y: 0 });
  for (const bounds of [[0.15, -0.16, 0.85, 0.70], [0.05, 0.30, 0.96, 1.18]]) {
    const fit = fitBoundsToViewport(bounds, padX, padY);
    assert.ok(fit);
    assert.equal(fit.zoom, 1, 'tall headwear pans instead of shrinking the face');
    const xs = [bounds[0], bounds[2]].map((x) => fit.zoom * (2 * x - 1) + fit.x);
    const ys = [bounds[1], bounds[3]].map((y) => fit.zoom * (1 - 2 * y) + fit.y);
    assert.ok(Math.min(...xs) >= -1 + padX - 1e-9 && Math.max(...xs) <= 1 - padX + 1e-9);
    assert.ok(Math.min(...ys) >= -1 + padY - 1e-9 && Math.max(...ys) <= 1 - padY + 1e-9);
  }
  const giant = fitBoundsToViewport([0.05, -0.8, 0.95, 0.85], padX, padY);
  assert.ok(giant && giant.zoom < 1);
  assert.equal(fitBoundsToViewport([0.5, 0.6, 0.5, 0.4], padX, padY), null);
});
