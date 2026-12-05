// Regression test: the +1 board must open with my team in DEFENSIVE_FORMATION,
// never in the old rotation-square layout. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';   // ships with Vite; bundles the app's extensionless imports

const entry = fileURLToPath(new URL('../src/utils/courtAnnotations.js', import.meta.url));
const { output } = await build({ input: entry, write: false, output: { format: 'esm' } });
const { DEFENSIVE_FORMATION, defaultPlayerPositions } =
  await import('data:text/javascript,' + encodeURIComponent(output[0].code));

const rotation = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];        // slot i = P(i+1)
const OLD_SQUARES = [[0.8, 0.84], [0.8, 0.62], [0.5, 0.62], [0.2, 0.62], [0.2, 0.84], [0.5, 0.84]];
const near = (a, b, tol = 0.02) => Math.abs(a.x - b[0]) < tol && Math.abs(a.y - b[1]) < tol;

// Target layout (my half at the bottom)
const TARGET = {
  p4: { x: 0.22, y: 0.52 }, p3: { x: 0.50, y: 0.52 }, p2: { x: 0.78, y: 0.52 },
  p5: { x: 0.36, y: 0.68 }, p1: { x: 0.64, y: 0.68 },
  p6: { x: 0.50, y: 0.88 },
};

test('each spot matches the target layout', () => {
  const pos = defaultPlayerPositions(rotation, false);
  for (const [id, want] of Object.entries(TARGET)) assert.deepEqual(pos[id], want, `${id.toUpperCase()} position`);
});

test('blockers just below the net, P5 / P1 in the gaps between them, P6 behind', () => {
  const pos = defaultPlayerPositions(rotation, false);
  for (const id of ['p4', 'p3', 'p2']) assert.ok(pos[id].y > 0.5 && pos[id].y < 0.55);
  assert.ok(pos.p4.x < pos.p5.x && pos.p5.x < pos.p3.x && pos.p3.x < pos.p1.x && pos.p1.x < pos.p2.x, 'P5 between P4 and P3, P1 between P3 and P2');
  assert.ok(pos.p6.y > pos.p5.y && pos.p6.x === 0.5);
});

test('no player starts in its old rotation square', () => {
  const pos = defaultPlayerPositions(rotation, false);
  rotation.forEach((id, i) => assert.ok(!near(pos[id], OLD_SQUARES[i]), `P${i + 1} is back in its old square`));
});

test('flipped court mirrors the formation vertically', () => {
  const normal = defaultPlayerPositions(rotation, false);
  const flipped = defaultPlayerPositions(rotation, true);
  for (const id of rotation) {
    assert.equal(flipped[id].x, normal[id].x);
    assert.ok(Math.abs(flipped[id].y - (1 - normal[id].y)) < 1e-9);
  }
});

test('each rotation slot keeps its identity', () => {
  const pos = defaultPlayerPositions(['a', 'b', 'c', 'd', 'e', 'f'], false);
  ['a', 'b', 'c', 'd', 'e', 'f'].forEach((id, i) => assert.deepEqual(pos[id], DEFENSIVE_FORMATION[i]));
});
