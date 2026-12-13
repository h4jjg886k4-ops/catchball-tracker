// Attack type on board drawings: 'hit' (default) or 'tip' over the block.
// Old drawings have no attackType and count as hits. Tip zones use the 🏐. `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

const entry = fileURLToPath(new URL('../src/utils/scouting.js', import.meta.url));
const { output } = await build({ input: entry, write: false, output: { format: 'esm' } });
const S = await import('data:text/javascript,' + encodeURIComponent(output[0].code));

const players = [{ id: 'dana', number: '7', name: 'Dana' }];
let n = 0;
// an analyzed-team attack point by Dana: event + drawing, landing at `ball`
function point(ball, attackType, extra = {}) {
  const id = `e${++n}`;
  return {
    ev: { id, type: 'attack_win_3rd', playerId: 'dana', scouting: true, homeScore: n, opponentScore: 0 },
    d: { id: `d${n}`, eventId: id, side: 'analyzed', outcome: 'point', method: 'attack', attackerId: 'dana', paths: [{ points: [{ x: 0.4, y: 0.6 }, ball] }], ballLanding: ball, ...(attackType ? { attackType } : {}), ...extra },
  };
}
const set = items => ({ events: items.map(i => i.ev), attackDrawings: items.map(i => i.d) });
const centerFront = { x: 0.5, y: 0.4 };   // just over the net, middle
const leftBack = { x: 0.15, y: 0.1 };

test('tips share, count and the most common tip zone (by the 🏐)', () => {
  const items = [point(centerFront, 'tip'), point(centerFront, 'tip'), point({ x: 0.2, y: 0.38 }, 'tip'),
    ...Array.from({ length: 7 }, () => point(leftBack, 'hit'))];
  const tip = S.playerTipInsight([set(items)], 'dana');
  assert.deepEqual({ n: tip.n, total: tip.total, pct: tip.pct, zone: tip.zone, small: tip.small }, { n: 3, total: 10, pct: 30, zone: 'center-front', small: false });
  assert.equal(S.scoutPlayerTable([set(items)], players).rows[0].tips, 3);
});

test('old drawings without attackType count as hits', () => {
  const items = [point(leftBack), point(leftBack)];
  assert.equal(S.playerTipInsight([set(items)], 'dana'), null);
  assert.equal(S.scoutPlayerTable([set(items)], players).rows[0].tips, 0);
});

test('a tip drawn on the flipped (180°) board lands in the same zone', () => {
  const turned = { x: 1 - centerFront.x, y: 1 - centerFront.y };
  const items = [point(turned, 'tip', { flipped: true, flipMode: 'rotate180', paths: [{ points: [{ x: 0.6, y: 0.4 }, turned] }] })];
  assert.equal(S.playerTipInsight([set(items)], 'dana').zone, 'center-front');
});

test('small sample is flagged; exports carry a Tips column and the tip insight', () => {
  const items = [point(centerFront, 'tip'), point(leftBack, 'hit')];
  assert.equal(S.playerTipInsight([set(items)], 'dana').small, true);
  const r = S.scoutingReport({ sets: [set(items)], homeTeam: { players } });
  assert.ok(r.points.head.includes('Tips'));
  assert.equal(r.points.rows[0][r.points.head.indexOf('Tips')], 1);
  assert.ok(r.insights.some(x => x.startsWith('#7 Dana tips 50% of their attacks (1 of 2)')));
});
