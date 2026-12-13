// The flip turns the court 180°: a shot drawn with my team at the top must read
// exactly like the same shot drawn with my team at the bottom. Drawings saved
// before the rotation (flipped, no flipMode) keep the old y-only mirror. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

const load = async file => {
  const entry = fileURLToPath(new URL(`../src/utils/${file}`, import.meta.url));
  const { output } = await build({ input: entry, write: false, output: { format: 'esm' } });
  return import('data:text/javascript,' + encodeURIComponent(output[0].code));
};
const O = await load('courtOrientation.js');
const G = await load('drawingGeometry.js');
const S = await load('scouting.js');

const close = (a, b) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
const turn = p => ({ x: 1 - p.x, y: 1 - p.y });

// A real shot seen with my team at the bottom: from the opponent's left-front
// (x 0.2) across to my right-back corner, ball in zone 1
const line = [{ x: 0.2, y: 0.12 }, { x: 0.45, y: 0.45 }, { x: 0.78, y: 0.86 }];
const ball = { x: 0.8, y: 0.9 };
const players = [{ playerId: 'p4', x: 0.22, y: 0.52 }, { playerId: 'p1', x: 0.64, y: 0.68 }];
const bottomView = { paths: [{ points: line }], ballLanding: ball, playerPositions: players, startPoint: line[0], endPoint: ball, flipped: false, flipMode: 'rotate180' };
// The same shot drawn on the flipped board (my team at the top): every point turned 180°
const topView = {
  paths: [{ points: line.map(turn) }], ballLanding: turn(ball), playerPositions: players.map(p => ({ ...p, ...turn(p) })),
  startPoint: turn(line[0]), endPoint: turn(ball), flipped: true, flipMode: 'rotate180',
};

test('rotatePoint turns x and y', () => {
  assert.deepEqual(O.rotatePoint({ x: 0.2, y: 0.3 }), { x: 0.8, y: 0.7 });
});

test('the same shot drawn from either end gives the same arrow', () => {
  const a = G.attackShape(bottomView), b = G.attackShape(topView);
  assert.equal(a.strokes.length, b.strokes.length);
  a.strokes[0].forEach((p, i) => assert.ok(close(p, b.strokes[0][i]), `point ${i}`));
  assert.ok(close(a.start, b.start) && close(a.end, b.end));
});

test('…and the same ball landing, player positions and zone', () => {
  const na = O.normalizeDrawing(bottomView), nb = O.normalizeDrawing(topView);
  assert.ok(close(na.ballLanding, nb.ballLanding));
  nb.playerPositions.forEach((p, i) => assert.ok(close(p, na.playerPositions[i]), p.playerId));
  assert.deepEqual(S.zonesForPoint(S.landingPoint(topView)), S.zonesForPoint(S.landingPoint(bottomView)));
  assert.deepEqual(S.zonesForPoint(S.landingPoint(topView)), { side: 'right', depth: 'back' });
});

test('old flipped drawings (no flipMode) keep the y-only mirror', () => {
  const old = { paths: [{ points: [{ x: 0.2, y: 0.88 }, { x: 0.7, y: 0.2 }] }], ballLanding: { x: 0.7, y: 0.15 }, flipped: true };
  const n = O.normalizeDrawing(old);
  assert.ok(close(n.paths[0].points[0], { x: 0.2, y: 0.12 }), 'x unchanged, y mirrored');
  assert.ok(close(n.ballLanding, { x: 0.7, y: 0.85 }));
  assert.equal(n.flipped, false);
});

test('unflipped drawings are untouched; missing fields do not crash', () => {
  assert.equal(O.normalizeDrawing(bottomView), bottomView);
  const n = O.normalizeDrawing({ flipped: true, flipMode: 'rotate180' });
  assert.deepEqual(n.paths, []);
  assert.equal(n.startPoint, undefined);
});
