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

test('blockers P4/P3/P2 on the net line, left / center / right', () => {
  const pos = defaultPlayerPositions(rotation, false);
  const net = [pos.p4, pos.p3, pos.p2];
  for (const p of net) assert.ok(p.y > 0.5 && p.y < 0.56, `blocker y ${p.y} should be at the net`);
  assert.ok(pos.p4.x < pos.p3.x && pos.p3.x < pos.p2.x, 'P4 left, P3 center, P2 right');
  assert.equal(pos.p3.x, 0.5);
});

test('P5 and P1 on the middle line, P6 on the back line centered', () => {
  const pos = defaultPlayerPositions(rotation, false);
  assert.equal(pos.p5.y, pos.p1.y);
  assert.ok(pos.p5.y > 0.7 && pos.p5.y < 0.78, 'middle line halfway between net and back line');
  assert.ok(pos.p5.x < 0.5 && pos.p1.x > 0.5, 'P5 left, P1 right');
  assert.equal(pos.p6.x, 0.5);
  assert.ok(pos.p6.y > 0.92, 'P6 on the back line');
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
