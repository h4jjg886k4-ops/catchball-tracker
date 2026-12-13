// Player annotations on the manual "+1 opponent" court popup.
// Errors tagged here live only on the drawing — they never create events or change the score.
import { EVENT_TYPES as T, OPPONENT_SCORE_EVENTS } from './constants';
import { rotatePoint } from './courtOrientation';

export const PLAYER_ERROR_TYPES = [
  { type: T.DEFENSE_ERROR,          labelKey: 'annotDefenceError',       shortKey: 'annotDefenceShort' },
  { type: T.BLOCK_ERROR,            labelKey: 'annotBlockPositionError', shortKey: 'annotBlockShort' },
  { type: T.DEFENCE_LOCATION_ERROR, labelKey: 'annotLocationError',      shortKey: 'annotLocationShort' },
];

export function playerErrorLabelKey(errorType) {
  return PLAYER_ERROR_TYPES.find(e => e.type === errorType)?.labelKey ?? null;
}

// Defensive starting formation on my half of the +1 board, in normalized canvas
// coords with my team at the bottom (net at y = 0.5, back line ≈ 0.98).
// Indexed by rotation slot: the player in P4 takes the left blocker spot, etc.
export const DEFENSIVE_FORMATION = [
  { x: 0.64, y: 0.68 }, // P1 — middle line, gap between center and right blockers
  { x: 0.78, y: 0.52 }, // P2 — right blocker, just below the net
  { x: 0.50, y: 0.52 }, // P3 — center blocker
  { x: 0.22, y: 0.52 }, // P4 — left blocker
  { x: 0.36, y: 0.68 }, // P5 — middle line, gap between left and center blockers
  { x: 0.50, y: 0.88 }, // P6 — back line, centered
];

// { [playerId]: { x, y } } for everyone in the rotation, in the canvas's current
// orientation. Flipped = my team at the top, the court turned 180° (P4 on the right).
export function defaultPlayerPositions(rotation, flipped) {
  const positions = {};
  (rotation || []).forEach((id, i) => {
    if (!id || !DEFENSIVE_FORMATION[i]) return;
    positions[id] = flipped ? rotatePoint(DEFENSIVE_FORMATION[i]) : { ...DEFENSIVE_FORMATION[i] };
  });
  return positions;
}

// ── Positive tags (excellent defence) ─────────────────────────────────────────
export const EXCELLENT_DEFENCE = 'excellent_defence';

// Pickable defence zones on my half (my team at the bottom). Front row runs from
// the net (0.5) to the attack line (≈0.74), back row from there to the back line.
export const DEFENCE_ZONES = [
  { id: 'left',   labelKey: 'zoneLeft',   center: { x: 0.18, y: 0.74 } },
  { id: 'center', labelKey: 'zoneCenter', center: { x: 0.50, y: 0.74 } },
  { id: 'right',  labelKey: 'zoneRight',  center: { x: 0.82, y: 0.74 } },
  { id: 'front',  labelKey: 'zoneFront',  center: { x: 0.50, y: 0.62 } },
  { id: 'back',   labelKey: 'zoneBack',   center: { x: 0.50, y: 0.86 } },
  { id: 'P1', label: 'P1', center: { x: 0.82, y: 0.86 } },
  { id: 'P2', label: 'P2', center: { x: 0.82, y: 0.62 } },
  { id: 'P3', label: 'P3', center: { x: 0.50, y: 0.62 } },
  { id: 'P4', label: 'P4', center: { x: 0.18, y: 0.62 } },
  { id: 'P5', label: 'P5', center: { x: 0.18, y: 0.86 } },
  { id: 'P6', label: 'P6', center: { x: 0.50, y: 0.86 } },
];


// "✓ #5 Dana · Excellent defence (Left)" for a defence_excellent event or an old tag
export function describeExcellentDefence(item, player, t) {
  return `✓ ${player ? `#${player.number} ${player.name}` : '—'} · ${describePositiveTag(item, t)}`;
}

// Excellent defences of one player, oldest first: events + old board tags.
// `setNumbers[i]` is the 1-based number of `sets[i]`.
export function listExcellentDefences(playerId, sets, setNumbers) {
  const out = [];
  (sets || []).forEach((set, i) => {
    const setNumber = setNumbers?.[i] ?? i + 1;
    for (const ev of set.events || []) {
      if (ev.type === T.DEFENCE_EXCELLENT && ev.playerId === playerId) {
        out.push({ id: ev.id, setNumber, timestamp: ev.timestamp ?? 0, zone: ev.zone ?? null, home: ev.homeScore, opp: ev.opponentScore });
      }
    }
    for (const d of [...(set.attackDrawings || []), ...(set.blockingDrawings || [])]) {
      (d.playerPositive || []).forEach((p, k) => {
        if (p.playerId !== playerId || p.type !== EXCELLENT_DEFENCE) return;
        const ev = d.eventId ? (set.events || []).find(e => e.id === d.eventId) : null;
        out.push({ id: `${d.id}-${k}`, setNumber, timestamp: ev?.timestamp ?? d.timestamp ?? 0, zone: p.zone ?? null, home: ev?.homeScore ?? null, opp: ev?.opponentScore ?? null });
      });
    }
  });
  return out.sort((a, b) => a.setNumber - b.setNumber || a.timestamp - b.timestamp);
}

// "Excellent defence (Left)" for a positive tag
export function describePositiveTag(tag, t) {
  const zone = zoneLabel(tag.zone, t);
  return zone ? `${t('excellentDefence')} (${zone})` : t('excellentDefence');
}

export function zoneLabel(zoneId, t) {
  const z = DEFENCE_ZONES.find(d => d.id === zoneId);
  return z ? (z.labelKey ? t(z.labelKey) : z.label) : null;
}

// Excellent defences per player from OLD +1 board tags (playerPositive on drawings).
// New ones are defence_excellent events, counted from the events themselves —
// the board no longer creates tags, so nothing is counted twice.
export function countExcellentDefences(playerId, sets) {
  let n = 0;
  for (const set of sets || []) {
    for (const d of [...(set.attackDrawings || []), ...(set.blockingDrawings || [])]) {
      n += (d.playerPositive || []).filter(p => p.playerId === playerId && p.type === EXCELLENT_DEFENCE).length;
    }
  }
  return n;
}

// Error tags from +1 board drawings that count as player errors (−1 each).
// A tag is linked to its rally by the drawing's eventId only. It is skipped when
// that rally's cause is already the same player with the same error type, so
// one mistake is never counted twice. Each record carries the score before the
// rally (for clutch / game-state stats) when the rally is known.
export function boardErrorTags(sets, playerId = null) {
  const out = [];
  (sets || []).forEach((set, setIndex) => {
    for (const d of [...(set.attackDrawings || []), ...(set.blockingDrawings || [])]) {
      const tags = d.playerErrors || [];
      if (!tags.length) continue;
      const ev = d.eventId ? (set.events || []).find(e => e.id === d.eventId) : null;
      for (const tag of tags) {
        if (playerId && tag.playerId !== playerId) continue;
        if (ev && ev.playerId === tag.playerId && ev.type === tag.errorType) continue;
        const theyScored = ev && (ev.scoringTeam === 'opponent' || OPPONENT_SCORE_EVENTS.has(ev.type));
        out.push({
          playerId: tag.playerId,
          type: tag.errorType,
          setIndex,
          eventId: ev?.id ?? null,
          timestamp: ev?.timestamp ?? d.timestamp ?? 0,
          scoreBefore: ev ? { home: ev.homeScore, opp: ev.opponentScore - (theyScored ? 1 : 0) } : null,
        });
      }
    }
  });
  return out;
}

// The drawing saved for a given event (manual +1 drawings carry the event's id)
export function findDrawingForEvent(set, event) {
  if (!set || !event?.id) return null;
  return (set.attackDrawings || []).find(d => d.eventId === event.id)
    ?? (set.blockingDrawings || []).find(d => d.eventId === event.id)
    ?? null;
}
