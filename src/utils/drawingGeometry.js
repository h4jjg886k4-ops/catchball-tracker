// What a saved board drawing shows: the strokes the coach really drew, the
// 🏐 landing and where the players stood. Everything is read in normalized
// orientation (my / the analyzed team at the bottom). Stored data is never
// rewritten — short accidental strokes are only skipped when reading.
import { normalizeDrawing } from './courtOrientation';
import { defaultPlayerPositions } from './courtAnnotations';

// A stroke shorter than this (in board coordinates, 0–1) is an accidental touch
// — e.g. a missed grab beside a player circle — not an attack line (≈ 50 px on an iPad)
export const MIN_STROKE_LEN = 0.06;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function strokeLength(points) {
  let len = 0;
  for (let i = 1; i < (points?.length ?? 0); i++) len += dist(points[i - 1], points[i]);
  return len;
}

export const isRealStroke = path => (path?.points?.length ?? 0) >= 2 && strokeLength(path.points) >= MIN_STROKE_LEN;

export function realStrokes(paths) {
  return (paths || []).filter(isRealStroke);
}

// { strokes: [[pt…]…], start, end, ball } — each real stroke as drawn; the last one
// continues to the 🏐 when one was placed. Old drawings with only startPoint /
// endPoint become one straight stroke. null when there is no line at all.
export function attackShape(raw) {
  const d = normalizeDrawing(raw);
  if (!d) return null;
  const ball = d.ballLanding ?? null;
  let strokes = realStrokes(d.paths).map(p => p.points.map(pt => ({ x: pt.x, y: pt.y })));
  if (!strokes.length && d.startPoint && d.endPoint && dist(d.startPoint, d.endPoint) >= MIN_STROKE_LEN) {
    strokes = [[d.startPoint, d.endPoint]];
  }
  if (!strokes.length) return null;
  const last = strokes[strokes.length - 1];
  if (ball && dist(last[last.length - 1], ball) > 0.01) last.push(ball);
  const end = last[last.length - 1];
  return { strokes, start: strokes[0][0], end, ball };
}

// Total drawn length of a shape (all strokes)
export const shapeLength = shape => (shape ? shape.strokes.reduce((n, s) => n + strokeLength(s), 0) : 0);

// Distance from point p to segment a–b, in pixels for a w × h canvas
function segDistPx(p, a, b, w, h) {
  const ax = a.x * w, ay = a.y * h, bx = b.x * w, by = b.y * h, px = p.x * w, py = p.y * h;
  const dx = bx - ax, dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Index of the drawing whose line (or 🏐) is nearest to a tap, within tolPx; else -1
export function hitTestDrawings(drawings, pt, w, h, tolPx = 18) {
  let best = -1, bestD = tolPx;
  drawings.forEach((raw, i) => {
    const shape = attackShape(raw);
    const ball = normalizeDrawing(raw)?.ballLanding;
    let dmin = Infinity;
    for (const s of shape?.strokes ?? []) {
      for (let k = 1; k < s.length; k++) dmin = Math.min(dmin, segDistPx(pt, s[k - 1], s[k], w, h));
    }
    if (ball) dmin = Math.min(dmin, Math.hypot((ball.x - pt.x) * w, (ball.y - pt.y) * h));
    if (dmin <= bestD) { bestD = dmin; best = i; }
  });
  return best;
}

// The event a drawing annotates (by eventId), in the given sets
export function eventForDrawing(drawing, sets) {
  if (!drawing?.eventId) return null;
  for (const s of sets || []) {
    const ev = (s.events || []).find(e => e.id === drawing.eventId);
    if (ev) return ev;
  }
  return null;
}

// Did this board show my players (the +1 opponent board or the ⛔ board)?
// Scouting boards and the older plain attack boards did not.
const BOARD_EVENT_TYPES = new Set(['manual_score', 'defense_error', 'block_error', 'defence_location_error']);
export function hadPlayerCircles(drawing, event) {
  if (drawing?.side) return false;
  if (drawing?.playerPositions?.length || drawing?.playerErrors?.length) return true;
  return !!event && BOARD_EVENT_TYPES.has(event.type) && (event.type !== 'manual_score' || event.scoringTeam === 'opponent');
}

// Where my players stood on a drawing's board, normalized, with their tags:
// [{ playerId, x, y, errors: [errorType…], positive: bool }]. The saved
// positions when the coach moved someone, else the default formation of that
// rally's rotation. [] when the board had no player circles.
export function boardPlayers(raw, sets) {
  const event = eventForDrawing(raw, sets);
  if (!hadPlayerCircles(raw, event)) return [];
  const d = normalizeDrawing(raw);
  let spots = (d.playerPositions || []).map(p => ({ playerId: p.playerId, x: p.x, y: p.y }));
  if (!spots.length) {
    const rotation = event?.rotationSnapshot;
    if (!Array.isArray(rotation)) return [];
    spots = Object.entries(defaultPlayerPositions(rotation, false)).map(([playerId, p]) => ({ playerId, x: p.x, y: p.y }));
  }
  return spots.map(s => ({
    ...s,
    errors: (d.playerErrors || []).filter(e => e.playerId === s.playerId).map(e => e.errorType),
    positive: (d.playerPositive || []).some(e => e.playerId === s.playerId),
  }));
}
