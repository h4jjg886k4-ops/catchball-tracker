// Scouting mode: analyzing a team that is not mine. The analyzed team is the
// home slot (the side with the roster); the other side is a plain opponent.
// Points use the normal scoring events — scouting only adds metadata on the
// drawings (side / outcome / method / attackerId / involvedPlayerId).
import { EVENT_TYPES as T, rallyWinner } from './constants';
import { normalizeDrawing } from './courtOrientation';

export const SCOUTING = 'scouting';

export const isScoutingMatch = match => match?.mode === SCOUTING;

// How the analyzed team scored: method → event type (existing home-scoring types)
export const SCOUT_POINT_METHODS = [
  { method: 'attack', type: T.ATTACK_WIN_3RD, labelKey: 'scoutAttack',   logKey: 'scoutAttackPoint',   emoji: '⚡', draw: true },
  { method: 'ace',    type: T.ACE,            labelKey: 'scoutAce',      logKey: 'scoutAcePoint',      emoji: '🎯', draw: true },
  { method: 'block',  type: T.BLOCK,          labelKey: 'scoutBlock',    logKey: 'scoutBlockPoint',    emoji: '🧱', draw: false },
  { method: 'error',  type: T.OPPONENT_ERROR, labelKey: 'scoutOppError', logKey: 'scoutOppErrorPoint', emoji: '🎁', draw: false },
];

// How the analyzed team lost a rally (tag on the "point for the opponent" board)
export const SCOUT_LOST_METHODS = [
  { method: 'attack', labelKey: 'scoutAttack' },
  { method: 'ace',    labelKey: 'scoutAce' },
  { method: 'block',  labelKey: 'scoutBlock' },
  { method: 'error',  labelKey: 'scoutOwnError' },
];

export const SCOUT_ZONES = ['left', 'center', 'right', 'front', 'back'];
export const SMALL_SAMPLE = 5;
const ATTACK_LINE = 0.24;   // distance of the attack line from the net, in board coords

// Event types that count as a player's own point (attack, ace, block)
const PLAYER_SCORING = new Set([T.ATTACK_WIN_2ND, T.ATTACK_WIN_3RD, T.ACE, T.BLOCK]);
const methodOfEvent = type => (type === T.ACE ? 'ace' : type === T.BLOCK ? 'block' : 'attack');

// Log label key for a scouting event, or null to use the normal label
export function scoutEventLabelKey(ev) {
  if (!ev?.scouting) return null;
  return SCOUT_POINT_METHODS.find(m => m.type === ev.type)?.logKey ?? null;
}

// Drawings of the analyzed team's own points (never shown on the opponent-attack heatmaps)
export const isAnalyzedDrawing = d => d?.side === 'analyzed';
export const opponentAttackDrawings = set => (set?.attackDrawings || []).filter(d => !isAnalyzedDrawing(d));

// Where the ball ended, normalized to "analyzed team at the bottom"
export function landingPoint(raw) {
  const d = normalizeDrawing(raw);
  return d?.ballLanding ?? d?.endPoint ?? null;
}

// Left / Center / Right by thirds of the width (seen from the analyzed team's
// baseline); Front / Back within the half where the ball landed, split at the
// attack line (0.24 from the net on the board, as in DEFENCE_ZONES)
export function zonesForPoint(pt) {
  if (!pt) return null;
  const side = pt.x < 1 / 3 ? 'left' : pt.x > 2 / 3 ? 'right' : 'center';
  const distFromNet = Math.abs(pt.y - 0.5);
  const depth = distFromNet < ATTACK_LINE ? 'front' : 'back';
  return { side, depth };
}

// { total, zones: { left: { n, pct }, … }, small } over drawings with a landing spot
export function zoneSplit(drawings) {
  const counts = Object.fromEntries(SCOUT_ZONES.map(z => [z, 0]));
  let total = 0;
  for (const d of drawings) {
    const z = zonesForPoint(landingPoint(d));
    if (!z) continue;
    total++;
    counts[z.side]++;
    counts[z.depth]++;
  }
  const zones = Object.fromEntries(SCOUT_ZONES.map(z => [z, {
    n: counts[z],
    pct: total ? Math.round(counts[z] / total * 100) : null,
  }]));
  return { total, zones, small: total > 0 && total < SMALL_SAMPLE };
}

// The analyzed team's scoring drawings for one player (attack + ace)
export function playerDrawings(sets, playerId) {
  return sets.flatMap(s => (s.attackDrawings || []).filter(d => isAnalyzedDrawing(d) && d.attackerId === playerId));
}

// Drawings of the attacks that beat the analyzed team
export function lostDrawings(sets) {
  return sets.flatMap(s => (s.attackDrawings || []).filter(d => d.side === 'opponent'));
}

// Points table: players ranked by points (attack, ace, block)
export function scoutPlayerTable(sets, players) {
  const events = sets.flatMap(s => s.events || []);
  const teamPoints = events.filter(e => rallyWinner(e) === 'home').length;
  const rows = players.map(player => {
    const own = events.filter(e => e.playerId === player.id && PLAYER_SCORING.has(e.type));
    const by = { attack: 0, ace: 0, block: 0 };
    own.forEach(e => { by[methodOfEvent(e.type)]++; });
    const drawings = playerDrawings(sets, player.id);
    return {
      player,
      points: own.length,
      ...by,
      attacksLogged: drawings.filter(d => d.method === 'attack' && landingPoint(d)).length,
      tips: drawings.filter(d => d.method === 'attack' && d.attackType === 'tip').length,
      share: teamPoints ? Math.round(own.length / teamPoints * 100) : null,
    };
  });
  return {
    teamPoints,
    rows: rows
      .filter(r => r.points > 0 || r.attacksLogged > 0)
      .sort((a, b) => b.points - a.points || b.attack - a.attack || String(a.player.number).localeCompare(String(b.player.number), undefined, { numeric: true })),
  };
}

// How the analyzed team lost its rallies: { total, by: { attack, ace, block, error, untagged } }
export function lostBreakdown(sets) {
  const by = { attack: 0, ace: 0, block: 0, error: 0, untagged: 0 };
  let total = 0;
  for (const set of sets) {
    for (const ev of set.events || []) {
      if (rallyWinner(ev) !== 'opponent') continue;
      total++;
      const d = (set.attackDrawings || []).find(x => x.eventId === ev.id && x.side === 'opponent');
      by[d?.method && d.method in by ? d.method : 'untagged']++;
    }
  }
  return { total, by };
}

// Strongest left / center / right direction for one player, or null.
// `tied` lists the directions sharing the top count (then there is no single favourite).
export function playerInsight(sets, playerId) {
  const split = zoneSplit(playerDrawings(sets, playerId));
  if (!split.total) return null;
  const sides = ['left', 'center', 'right'];
  const top = Math.max(...sides.map(z => split.zones[z].n));
  const tied = sides.filter(z => split.zones[z].n === top);
  return { zone: tied[0], tied, n: top, total: split.total, pct: split.zones[tied[0]].pct, small: split.small };
}

// How often a player tips over the block, out of their attack drawings, and the
// most common landing zone of those tips (by the 🏐): { n, total, pct, zone, small }
export function playerTipInsight(sets, playerId) {
  const attacks = playerDrawings(sets, playerId).filter(d => d.method === 'attack');
  const tips = attacks.filter(d => d.attackType === 'tip');
  if (!tips.length) return null;
  const combos = {};
  for (const d of tips) {
    const z = zonesForPoint(landingPoint(d));
    if (z) combos[`${z.side}-${z.depth}`] = (combos[`${z.side}-${z.depth}`] ?? 0) + 1;
  }
  const best = Object.entries(combos).sort((a, b) => b[1] - a[1]);
  const zone = best.length && (best.length === 1 || best[0][1] > best[1][1]) ? best[0][0] : null;
  return { n: tips.length, total: attacks.length, pct: Math.round(tips.length / attacks.length * 100), zone, small: attacks.length < SMALL_SAMPLE };
}

// Tables for the Excel / PDF exports (English, like the rest of the exports),
// for the selected set (null = all sets)
export function scoutingReport(match, selectedSetIdx = null) {
  const sets = match.sets.filter((_, i) => selectedSetIdx === null || i === selectedSetIdx);
  const setsLabel = selectedSetIdx === null ? 'All sets' : `Set ${selectedSetIdx + 1}`;
  const { teamPoints, rows } = scoutPlayerTable(sets, match.homeTeam.players);
  const zoneCells = split => SCOUT_ZONES.map(z => (split.total ? `${split.zones[z].pct}% (${split.zones[z].n})` : '-'));
  const ZONE_HEAD = ['Left', 'Center', 'Right', 'Front', 'Back'];
  const DIR = { left: 'the left side', center: 'the center', right: 'the right side' };
  const breakdown = lostBreakdown(sets);
  const lostSplit = zoneSplit(lostDrawings(sets));
  return {
    setsLabel,
    teamPoints,
    points: {
      head: ['#', 'Player', 'Pts', 'Attack', 'Ace', 'Block', 'Attacks logged', 'Tips', 'Share'],
      rows: rows.map(r => [r.player.number, r.player.name, r.points, r.attack, r.ace, r.block, r.attacksLogged, r.tips, r.share !== null ? `${r.share}%` : '-']),
    },
    zones: {
      head: ['#', 'Player', ...ZONE_HEAD, 'Landing spots'],
      rows: rows
        .map(r => ({ r, split: zoneSplit(playerDrawings(sets, r.player.id)) }))
        .filter(({ split }) => split.total > 0)
        .map(({ r, split }) => [r.player.number, r.player.name, ...zoneCells(split), split.total + (split.small ? ' (small sample)' : '')]),
    },
    insights: rows.map(r => {
      const ins = playerInsight(sets, r.player.id);
      if (!ins) return null;
      const main = ins.tied.length > 1
        ? `#${r.player.number} ${r.player.name} has no single favourite direction: ${ins.tied.map(z => DIR[z]).join(' and ')} (${ins.n} each of ${ins.total})`
        : `#${r.player.number} ${r.player.name} scores ${ins.pct}% of their logged points to ${DIR[ins.zone]} (${ins.n} of ${ins.total})`;
      return main + (ins.small ? ' — small sample' : '');
    }).filter(Boolean).concat(rows.map(r => {
      const tip = playerTipInsight(sets, r.player.id);
      return tip && `#${r.player.number} ${r.player.name} tips ${tip.pct}% of their attacks (${tip.n} of ${tip.total})${tip.zone ? `, mostly to the ${tip.zone}` : ''}${tip.small ? ' — small sample' : ''}`;
    }).filter(Boolean)),
    lost: {
      total: breakdown.total,
      head: ['How', 'Count', 'Share'],
      rows: [['Attack', 'attack'], ['Ace', 'ace'], ['Block', 'block'], ['Their own error', 'error'], ['Not tagged', 'untagged']]
        .map(([label, k]) => [label, breakdown.by[k], breakdown.total ? `${Math.round(breakdown.by[k] / breakdown.total * 100)}%` : '-']),
      zoneHead: [...ZONE_HEAD, 'Landing spots'],
      zoneRow: [...zoneCells(lostSplit), lostSplit.total + (lostSplit.small ? ' (small sample)' : '')],
    },
  };
}
