// Court drawing orientation.
// 'normal'  — my team at the bottom, opponent at the top (the canonical view)
// 'flipped' — my team at the top: the court turned 180° (P4 on the right at the net)
// Drawings keep the raw canvas coordinates they were drawn with plus a `flipped`
// flag; everything that reads them goes through normalizeDrawing() first.
// New drawings also carry flipMode: 'rotate180'. Drawings saved before that have
// no flipMode and were made on the old mirrored board (top / bottom swapped only),
// so they keep the old y-only normalization — nothing saved changes.

export const COURT_ORIENTATION = { NORMAL: 'normal', FLIPPED: 'flipped' };

export function isFlipped(orientation) {
  return orientation === COURT_ORIENTATION.FLIPPED;
}

// The old flip (drawings without flipMode): top and bottom swapped, y -> 1 - y
export function mirrorPoint(pt) {
  return pt ? { ...pt, y: 1 - pt.y } : pt;
}

export const FLIP_MODE_ROTATE = 'rotate180';

// The court turned around: x -> 1 - x and y -> 1 - y
export function rotatePoint(pt) {
  return pt ? { ...pt, x: 1 - pt.x, y: 1 - pt.y } : pt;
}

export function rotatePaths(paths) {
  return (paths || []).map(path => ({ ...path, points: path.points.map(rotatePoint) }));
}

// Returns the drawing in canonical orientation (opponent on top, attacking downward)
export function normalizeDrawing(drawing) {
  if (!drawing?.flipped) return drawing;
  const turn = drawing.flipMode === FLIP_MODE_ROTATE ? rotatePoint : mirrorPoint;
  return {
    ...drawing,
    paths: (drawing.paths || []).map(path => ({ ...path, points: (path.points || []).map(turn) })),
    startPoint: turn(drawing.startPoint),
    endPoint: turn(drawing.endPoint),
    ...(drawing.playerPositions ? { playerPositions: drawing.playerPositions.map(turn) } : {}),
    ...(drawing.ballLanding ? { ballLanding: turn(drawing.ballLanding) } : {}),
    ...(drawing.playerPositive ? {
      playerPositive: drawing.playerPositive.map(p => (p.position ? { ...p, position: turn(p.position) } : p)),
    } : {}),
    flipped: false,
  };
}
