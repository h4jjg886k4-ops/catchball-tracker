// Rally-level analysis shared by the score timeline, the momentum / pressure
// phases and the on-court plus/minus. Every rally-ending event counts, manual
// +1s included (rallyWinner).
import { rallyWinner } from './constants';

export const RUN_MIN = 3;            // a run = 3+ points in a row by one side
export const TRAIL_PRESSURE = 3;     // trailing by 3+ is a pressure moment
const FRONT_ROW_SLOTS = [1, 2, 3];   // P2, P3, P4 in rotationSnapshot

// Rallies of one set in order: { n, winner, before, after, lineup, serving, eventId }
// lineup = the 6 player ids on court (from the event's saved rotation) or null.
export function setRallies(set) {
  const out = [];
  for (const ev of set.events || []) {
    const winner = rallyWinner(ev);
    if (!winner) continue;
    const snap = Array.isArray(ev.rotationSnapshot) ? ev.rotationSnapshot : null;
    out.push({
      n: out.length + 1,
      winner,
      after:  { home: ev.homeScore, opp: ev.opponentScore },
      before: { home: ev.homeScore - (winner === 'home' ? 1 : 0), opp: ev.opponentScore - (winner === 'opponent' ? 1 : 0) },
      lineup: snap && snap.filter(Boolean).length === 6 ? snap : null,
      serving: ev.servingTeam ?? null,
      eventId: ev.id,
    });
  }
  return out;
}

// Runs of RUN_MIN+ consecutive points by one side
export function findRuns(rallies, min = RUN_MIN) {
  const runs = [];
  let i = 0;
  while (i < rallies.length) {
    let j = i;
    while (j + 1 < rallies.length && rallies[j + 1].winner === rallies[i].winner) j++;
    const length = j - i + 1;
    if (length >= min) {
      runs.push({
        team: rallies[i].winner, start: rallies[i].n, end: rallies[j].n, length,
        from: rallies[i].before, to: rallies[j].after, lineup: rallies[i].lineup,
      });
    }
    i = j + 1;
  }
  return runs;
}

// Join flagged rally numbers into phases
function toPhases(rallies, flags, kind) {
  const phases = [];
  let cur = null;
  rallies.forEach((r, i) => {
    if (flags[i]) {
      if (!cur) cur = { kind, start: r.n, startIdx: i };
      cur.end = r.n; cur.endIdx = i;
    } else if (cur) { phases.push(cur); cur = null; }
  });
  if (cur) phases.push(cur);
  return phases.map(p => {
    const from = rallies[p.startIdx].before, to = rallies[p.endIdx].after;
    return {
      kind, start: p.start, end: p.end, from, to,
      net: (to.home - from.home) - (to.opp - from.opp),
      lineup: rallies[p.startIdx].lineup,
    };
  });
}

// Good momentum = our runs of 3+, or stretches where we won 4 of the last 5 rallies.
// Pressure = their runs of 3+, and rallies after which we trail by 3 or more.
export function findPhases(rallies) {
  const good = new Array(rallies.length).fill(false);
  const pressure = new Array(rallies.length).fill(false);
  const idxOf = n => n - 1;
  for (const run of findRuns(rallies)) {
    for (let n = run.start; n <= run.end; n++) (run.team === 'home' ? good : pressure)[idxOf(n)] = true;
  }
  for (let i = 4; i < rallies.length; i++) {
    const won = rallies.slice(i - 4, i + 1).filter(r => r.winner === 'home').length;
    if (won >= 4) for (let k = i - 4; k <= i; k++) good[k] = true;
  }
  rallies.forEach((r, i) => { if (r.after.opp - r.after.home >= TRAIL_PRESSURE) pressure[i] = true; });
  return {
    good: toPhases(rallies, good, 'good'),
    pressure: toPhases(rallies, pressure, 'pressure'),
    goodFlags: good,
    pressureFlags: pressure,
  };
}

// Per-set run summary: biggest run per side, opponent runs (3+) we ended, our
// runs that went on past 3 points
export function runSummary(rallies) {
  const runs = findRuns(rallies);
  const biggest = team => Math.max(0, ...runs.filter(r => r.team === team).map(r => r.length));
  const brokeTheirRuns = runs.filter(r => r.team === 'opponent' && rallies[r.end]?.winner === 'home').length;
  const extendedOurRuns = runs.filter(r => r.team === 'home' && r.length > RUN_MIN).length;
  return { biggestHome: biggest('home'), biggestOpp: biggest('opponent'), brokeTheirRuns, extendedOurRuns };
}

// ── On-court plus/minus ──────────────────────────────────────────────────────
const CONTEXTS = ['all', 'serving', 'receiving', 'front', 'back', 'good', 'pressure'];

function emptyRow(playerId) {
  const row = { playerId };
  for (const c of CONTEXTS) row[c] = { rallies: 0, won: 0, lost: 0 };
  return row;
}

// For each rally with a saved 6-player lineup, credit +1 / −1 to everyone on
// court, split by context. Rallies without rotation data are counted in `skipped`.
export function calcOnCourtImpact(sets, players) {
  const rows = Object.fromEntries(players.map(p => [p.id, emptyRow(p.id)]));
  let used = 0, skipped = 0;
  for (const set of sets) {
    const rallies = setRallies(set);
    const { goodFlags, pressureFlags } = findPhases(rallies);
    rallies.forEach((r, i) => {
      if (!r.lineup) { skipped++; return; }
      used++;
      r.lineup.forEach((id, slot) => {
        const row = rows[id];
        if (!row) return;
        const ctx = ['all',
          r.serving === 'home' ? 'serving' : r.serving === 'opponent' ? 'receiving' : null,
          FRONT_ROW_SLOTS.includes(slot) ? 'front' : 'back',
          goodFlags[i] ? 'good' : null,
          pressureFlags[i] ? 'pressure' : null,
        ].filter(Boolean);
        for (const c of ctx) {
          row[c].rallies++;
          if (r.winner === 'home') row[c].won++; else row[c].lost++;
        }
      });
    });
  }
  for (const row of Object.values(rows)) {
    for (const c of CONTEXTS) {
      const b = row[c];
      b.pm = b.won - b.lost;
      b.per10 = b.rallies > 0 ? Math.round(b.pm / b.rallies * 100) / 10 : null;
    }
  }
  return { rows, used, skipped };
}
