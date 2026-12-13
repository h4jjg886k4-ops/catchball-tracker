// Regression test: the heatmap must show the line the coach drew — full length,
// ending at the 🏐 — and never let a short accidental stroke (a missed grab beside
// a player circle at the net) become the start or end of the arrow. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

const entry = fileURLToPath(new URL('../src/utils/drawingGeometry.js', import.meta.url));
const { output } = await build({ input: entry, write: false, output: { format: 'esm' } });
const G = await import('data:text/javascript,' + encodeURIComponent(output[0].code));

const line = (a, b, n = 12) => ({ points: Array.from({ length: n }, (_, i) => ({ x: a.x + (b.x - a.x) * i / (n - 1), y: a.y + (b.y - a.y) * i / (n - 1) })) });
const stray = { points: [{ x: 0.51, y: 0.566 }, { x: 0.53, y: 0.575 }, { x: 0.545, y: 0.581 }] }; // ≈ 30 px beside P3, at the net
const near = (p, q, tol = 1e-9) => Math.abs(p.x - q.x) < tol && Math.abs(p.y - q.y) < tol;

const LONG = line({ x: 0.25, y: 0.1 }, { x: 0.3, y: 0.88 });
const drawnLen = G.strokeLength(LONG.points);

test('a stray stroke before the line does not shorten the arrow', () => {
  const ball = { x: 0.3, y: 0.9 };
  const shape = G.attackShape({ paths: [stray, LONG], ballLanding: ball, startPoint: stray.points[0], endPoint: ball });
  assert.ok(G.shapeLength(shape) >= drawnLen, `arrow ${G.shapeLength(shape).toFixed(3)} shorter than the drawn line ${drawnLen.toFixed(3)}`);
  assert.ok(near(shape.start, LONG.points[0]), 'arrow starts where the line starts, not at the net');
  assert.ok(near(shape.end, ball), 'arrow ends at the 🏐');
  assert.equal(shape.strokes.length, 1);
});

test('a stray stroke after the line (no 🏐) does not move the arrow end to the net', () => {
  const shape = G.attackShape({ paths: [LONG, stray], endPoint: stray.points.at(-1) });
  assert.ok(G.shapeLength(shape) >= drawnLen);
  assert.ok(near(shape.end, LONG.points.at(-1)), 'arrow ends where the line ends');
});

test('the arrow follows the drawn shape, not just a straight start→end segment', () => {
  const curved = { points: [{ x: 0.2, y: 0.1 }, { x: 0.5, y: 0.3 }, { x: 0.3, y: 0.8 }] };
  const shape = G.attackShape({ paths: [curved] });
  assert.equal(shape.strokes[0].length, 3, 'all points of the stroke are kept');
  assert.ok(G.shapeLength(shape) >= G.strokeLength(curved.points));
});

test('the arrow continues to the 🏐 when it was placed away from the line end', () => {
  const ball = { x: 0.5, y: 0.95 };
  const shape = G.attackShape({ paths: [LONG], ballLanding: ball });
  assert.ok(near(shape.end, ball));
  assert.ok(G.shapeLength(shape) > drawnLen);
});

test('old and partial drawings', () => {
  // only start / end points saved (no paths)
  const old = G.attackShape({ startPoint: { x: 0.2, y: 0.1 }, endPoint: { x: 0.7, y: 0.8 } });
  assert.equal(old.strokes.length, 1);
  // nothing but a tiny stroke → no arrow at all; nothing saved → no arrow, no crash
  assert.equal(G.attackShape({ paths: [stray] }), null);
  assert.equal(G.attackShape({}), null);
  assert.equal(G.attackShape({ paths: [{ points: [] }], ballLanding: { x: 0.5, y: 0.5 } }), null);
});

test('short strokes are filtered, real ones kept', () => {
  assert.equal(G.isRealStroke(stray), false);
  assert.equal(G.isRealStroke(LONG), true);
  assert.equal(G.isRealStroke({ points: [{ x: 0.5, y: 0.5 }] }), false);
});
