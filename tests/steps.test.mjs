// Steps is a player error like Attack Out: it gives the opponent the point and
// counts as an error, but opens no drawing popup. Net Touch and Blocked Attack
// still open it. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

const entry = fileURLToPath(new URL('../src/utils/constants.js', import.meta.url));
const { output } = await build({ input: entry, write: false, output: { format: 'esm' } });
const C = await import('data:text/javascript,' + encodeURIComponent(output[0].code));
const T = C.EVENT_TYPES;

test('Steps does not open the drawing popup, like Attack Out', () => {
  assert.equal(C.COURT_DRAW_EVENTS.has(T.ATTACK_STEPS), false);
  assert.equal(C.COURT_DRAW_EVENTS.has(T.ATTACK_OUT), false);
});

test('Net Touch and Blocked Attack still open it', () => {
  assert.ok(C.COURT_DRAW_EVENTS.has(T.ATTACK_NET_TOUCH));
  assert.ok(C.COURT_DRAW_EVENTS.has(T.ATTACK_BLOCKED));
});

test('Steps still gives the opponent the point and counts as a player error', () => {
  assert.ok(C.OPPONENT_SCORE_EVENTS.has(T.ATTACK_STEPS));
  assert.equal(C.rallyWinner({ type: T.ATTACK_STEPS }), 'opponent');
  assert.ok(C.PLAYER_ERROR_EVENTS.has(T.ATTACK_STEPS));
});
