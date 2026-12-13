export const VIEWS = {
  HOME: 'home',
  SETUP: 'setup',
  LIVE: 'live',
  STATS: 'stats',
  HISTORY: 'history',
};

export const EVENT_TYPES = {
  // Serve
  ACE:              'ace',
  SERVE_IN:         'serve_in',
  SERVE_ERROR:      'serve_error',
  // Attack – 2nd ball (player receives and immediately attacks)
  ATTACK_WIN_2ND:   'attack_win_2nd',   // wins the point
  ATTACK_CONT_2ND:  'attack_cont_2nd',  // rally continues, no point
  // Attack – 3rd ball (set + attack sequence)
  ATTACK_WIN_3RD:   'attack_win_3rd',   // wins the point
  ATTACK_CONT_3RD:  'attack_cont_3rd',  // rally continues, no point
  // Attack errors (always lose the point)
  ATTACK_OUT:       'attack_out',       // ball goes out of bounds
  ATTACK_BLOCKED:   'attack_blocked',   // opponent block wins the rally
  ATTACK_NET_TOUCH: 'attack_net_touch', // player touches the net during attack
  ATTACK_STEPS:     'attack_steps',     // steps / traveling during the attack
  // Defense
  DEFENSE_SUCCESS:  'defense_success',  // successful dig / defense
  DEFENSE_ERROR:    'defense_error',    // ball drops / failed defense
  DEFENCE_EXCELLENT:'defence_excellent',// excellent defence — non-scoring, optional zone
  BLOCK_TOUCH:      'block_touch',      // touched the block, rally continues
  BLOCK_MISTAKE:    'block_mistake',    // blocking mistake, coach decides on point
  // Setting
  SET_SUCCESS:      'set_success',      // clean set
  SET_ERROR:        'set_error',        // illegal / out / missed set
  // Other
  BLOCK:                    'block',                    // own team blocks opponent → point
  OPPONENT_ERROR:           'opponent_error',           // opponent mistake gives us a point
  FREE_BALL:                'free_ball',                // free ball received, rally continues
  // Defence coaching events (no point, neutral — track position mistakes)
  BLOCK_ERROR:              'block_error',              // wrong blocking position
  DEFENCE_LOCATION_ERROR:   'defence_location_error',  // wrong defensive position
  // Meta event — recorded to events[] for the log, but never affects score or stats
  SUBSTITUTION:             'substitution',
};

const T = EVENT_TYPES;

// Events that immediately score a point for HOME team
export const HOME_SCORE_EVENTS = new Set([
  T.ACE,
  T.ATTACK_WIN_2ND,
  T.ATTACK_WIN_3RD,
  T.BLOCK,
  T.OPPONENT_ERROR,
]);

// Events that immediately score a point for OPPONENT
export const OPPONENT_SCORE_EVENTS = new Set([
  T.SERVE_ERROR,
  T.ATTACK_OUT,
  T.ATTACK_BLOCKED,
  T.ATTACK_NET_TOUCH,
  T.ATTACK_STEPS,
  T.DEFENSE_ERROR,
  T.SET_ERROR,
  T.BLOCK_ERROR,
  T.DEFENCE_LOCATION_ERROR,
]);

// ── The single definitions of a player error and a player point ─────────────
// Every stat, table, card, export and the contribution score counts from these.
// A player error = a mistake by that player, whether or not it gave the opponent a point.
export const PLAYER_ERROR_EVENTS = new Set([
  T.SERVE_ERROR,
  T.ATTACK_OUT,
  T.ATTACK_STEPS,
  T.ATTACK_BLOCKED,
  T.ATTACK_NET_TOUCH,
  T.DEFENSE_ERROR,
  T.SET_ERROR,
  T.BLOCK_MISTAKE,
  T.BLOCK_ERROR,
  T.DEFENCE_LOCATION_ERROR,
]);
// A player point = a rally won by that player's own action. An opponent's error
// is not credited to any of our players; it's a team-level count (Opponent errors).
export const PLAYER_POINT_EVENTS = new Set([
  T.ACE,
  T.ATTACK_WIN_2ND,
  T.ATTACK_WIN_3RD,
  T.BLOCK,
]);

// Version of the stats rules. Bump it whenever counting changes so cached AI
// insights generated under older rules are flagged as outdated (not migrated).
// 2 = one error/points definition, board tags, manual points in rally stats.
export const STATS_VERSION = 2;

// Which team won the rally an event ended ('home' | 'opponent'), or null if the
// rally goes on. Manual +1 points count like any other point. Every rally-based
// stat (momentum, timeline, serve, set totals, rotation, clutch) uses this.
export function rallyWinner(event) {
  if (HOME_SCORE_EVENTS.has(event.type)) return 'home';
  if (OPPONENT_SCORE_EVENTS.has(event.type)) return 'opponent';
  if (event.type === 'manual_score') return event.scoringTeam ?? null;
  return null;
}

// Events that trigger the court attack drawing popup (opponent scored via an attack we could have defended).
// Steps is a player error like Attack Out: no direction or landing to draw, so no popup.
export const COURT_DRAW_EVENTS = new Set([
  T.DEFENSE_ERROR,
  T.ATTACK_BLOCKED,
  T.ATTACK_NET_TOUCH,
  T.SET_ERROR,
  T.BLOCK_MISTAKE,
  T.BLOCK_ERROR,
  T.DEFENCE_LOCATION_ERROR,
]);

// Events where rally continues (neither team scored yet)
export const NEUTRAL_EVENTS = new Set([
  T.SERVE_IN,
  T.ATTACK_CONT_2ND,
  T.ATTACK_CONT_3RD,
  T.DEFENSE_SUCCESS,
  T.SET_SUCCESS,
  T.FREE_BALL,
  T.BLOCK_TOUCH,
  T.DEFENCE_EXCELLENT,
  T.BLOCK_MISTAKE,
  T.SUBSTITUTION,
]);

/**
 * EVENT_CONFIG drives both the EventButtons UI and the event log labels.
 * score: '+1' | '-1' | null
 * color: 'green' | 'red' | 'blue' | 'slate'
 */
export const EVENT_CONFIG = [
  // ── SERVE ──────────────────────────────────────────────────────────
  { type: T.ACE,              label: 'Ace',              emoji: '🎯', score: '+1', color: 'green', category: 'serve' },
  { type: T.SERVE_IN,         label: 'Serve In',         emoji: '✅', score: null, color: 'blue',  category: 'serve' },
  { type: T.SERVE_ERROR,      label: 'Serve Error',      emoji: '❌', score: '-1', color: 'red',   category: 'serve' },
  // ── ATTACK ─────────────────────────────────────────────────────────
  { type: T.ATTACK_WIN_2ND,   label: 'Win – 2nd Ball',   emoji: '⚡', score: '+1', color: 'green', category: 'attack' },
  { type: T.ATTACK_CONT_2ND,  label: 'Continue – 2nd',   emoji: '↩️', score: null, color: 'blue',  category: 'attack' },
  { type: T.ATTACK_WIN_3RD,   label: 'Win – 3rd Ball',   emoji: '⚡', score: '+1', color: 'green', category: 'attack' },
  { type: T.ATTACK_CONT_3RD,  label: 'Continue – 3rd',   emoji: '↩️', score: null, color: 'blue',  category: 'attack' },
  { type: T.ATTACK_OUT,       label: 'Attack Out',        emoji: '💥', score: '-1', color: 'red',   category: 'attack' },
  { type: T.ATTACK_BLOCKED,   label: 'Blocked',           emoji: '🛑', score: '-1', color: 'red',   category: 'attack' },
  { type: T.ATTACK_NET_TOUCH, label: 'Net Touch',         emoji: '🕸️', score: '-1', color: 'red',   category: 'attack' },
  { type: T.ATTACK_STEPS,     label: 'Steps',             emoji: '👣', score: '-1', color: 'red',   category: 'attack' },
  // ── DEFENSE ────────────────────────────────────────────────────────
  { type: T.BLOCK_TOUCH,      label: 'Block Touch',      emoji: '🖐️', score: null, color: 'blue',  category: 'defense' },
  { type: T.DEFENCE_EXCELLENT,label: 'Excellent defence',emoji: '✨', score: null, color: 'green', category: 'defense' },
  { type: T.BLOCK_MISTAKE,    label: 'Blocking Mistake', emoji: '🚫', score: null, color: 'slate', category: 'defense' },
  { type: T.DEFENSE_ERROR,    label: 'Defense Error',    emoji: '⛔', score: '-1', color: 'red',   category: 'defense' },
  // ── SETTING ────────────────────────────────────────────────────────
  { type: T.SET_SUCCESS,      label: 'Successful Set',   emoji: '🙌', score: null, color: 'blue',  category: 'setting' },
  { type: T.SET_ERROR,        label: 'Setting Error',    emoji: '🔴', score: '-1', color: 'red',   category: 'setting' },
  // ── OTHER ──────────────────────────────────────────────────────────
  { type: T.BLOCK,                   label: 'Block',                   emoji: '🛡️', score: '+1', color: 'green', category: 'other' },
  { type: T.OPPONENT_ERROR,          label: 'Opponent Error',           emoji: '🎁', score: '+1', color: 'green', category: 'other' },
  { type: T.FREE_BALL,               label: 'Free Ball',                emoji: '🏐', score: null, color: 'slate', category: 'other' },
  // Defence coaching events (neutral, no scoring)
  { type: T.BLOCK_ERROR,             label: 'Block Error',              emoji: '🚧', score: '-1', color: 'red',   category: 'defense' },
  { type: T.DEFENCE_LOCATION_ERROR,  label: 'Defence Location Error',   emoji: '📍', score: '-1', color: 'red',   category: 'defense' },
  // Meta — substitution log entry (no scoring, not undoable)
  { type: T.SUBSTITUTION,            label: 'Substitution',             emoji: '🔄', score: null, color: 'slate', category: 'other' },
];

// Why my team got a manual +1 (saved as opponentErrorType on the event)
export const OPPONENT_ERROR_REASONS = [
  { type: 'attack_out', labelKey: 'oppErrAttackOut', shortKey: 'oppErrAttackOutShort' },
  { type: 'net_touch',  labelKey: 'oppErrNetTouch',  shortKey: 'oppErrNetTouchShort' },
  { type: 'general',    labelKey: 'oppErrGeneral',   shortKey: 'oppErrGeneralShort' },
];

export const POSITIONS = {
  SETTER: 'Setter',
  OPPOSITE: 'Opposite',
  OUTSIDE: 'Outside',
  MIDDLE: 'Middle',
  LIBERO: 'Libero',
  DS: 'DS',
};

export const POSITION_ABBR = {
  Setter: 'S',
  Opposite: 'OPP',
  Outside: 'OH',
  Middle: 'MB',
  Libero: 'L',
  DS: 'DS',
};

export const ROTATION_LAYOUT = [
  [4, 3, 2],  // front row: left → right
  [5, 6, 1],  // back row:  left → right
];

export const SET_WIN_SCORE = 25;
export const SET_5_WIN_SCORE = 15;
export const MIN_LEAD = 2;
