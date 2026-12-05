import { OPPONENT_ERROR_REASONS } from './constants';

// Side labels: which side of a match is "My Team", the "Analyzed team" or the
// "Opponent". The home slot is always the side whose players are tracked.
// Matches created before labels existed have no sideLabels and keep the
// original "My Team" / "Opponent" wording.

export const SIDE_LABEL = {
  MY_TEAM:  'myTeam',
  ANALYZED: 'analyzedTeam',
  OPPONENT: 'opponentSide',
};

const norm = s => (s || '').trim().toLowerCase();

// Labels for a new match from the two team names and the coach's starred team.
// Returns { home, opponent, needsPick } — needsPick when the coach should choose
// which side is analyzed (neither or both teams are the starred one).
export function resolveSideLabels(homeName, oppName, myTeamName) {
  const mine = norm(myTeamName);
  const homeIsMine = !!mine && norm(homeName) === mine;
  const oppIsMine  = !!mine && norm(oppName) === mine;
  if (homeIsMine && !oppIsMine) return { home: SIDE_LABEL.MY_TEAM, opponent: SIDE_LABEL.OPPONENT, needsPick: false };
  if (oppIsMine && !homeIsMine) return { home: SIDE_LABEL.OPPONENT, opponent: SIDE_LABEL.MY_TEAM, needsPick: false };
  return { home: SIDE_LABEL.ANALYZED, opponent: SIDE_LABEL.OPPONENT, needsPick: true };
}

// Translated labels for a match's two sides
export function sideLabelsFor(match, t) {
  const keys = match?.sideLabels;
  if (!keys) return { home: t('myTeam'), opponent: t('opponent') };
  return { home: t(keys.home), opponent: t(keys.opponent) };
}

// "Manual +1 — to Gingar (opponent error: attacked out)" for manual score events
export function describeManualScore(ev, match, t) {
  const team = ev.scoringTeam === 'opponent' ? match?.opponentTeam?.name : match?.homeTeam?.name;
  const base = t('manualToTeam', { team: team ?? '?' });
  const reasonKey = OPPONENT_ERROR_REASONS.find(r => r.type === ev.opponentErrorType)?.shortKey;
  return reasonKey ? `${base} (${t('oppErrPrefix', { reason: t(reasonKey) })})` : base;
}
