// Canvas drawing for the attack heatmaps (live heatmap and the Scouting tab).
// Drawings are normalized first, so the side at the bottom is always my / the analyzed team.
import { normalizeDrawing } from './courtOrientation';

const COURT_COLOR = '#0f2640';
const LINE_COLOR  = '#93c5fd';
const NET_COLOR   = '#fbbf24';

export function drawCourtBase(ctx, w, h, topLabel, bottomLabel) {
  ctx.fillStyle = COURT_COLOR;
  ctx.fillRect(0, 0, w, h);

  const margin = 20;
  const cw = w - margin * 2;
  const ch = h - margin * 2;

  ctx.strokeStyle = LINE_COLOR;
  ctx.lineWidth = 2;
  ctx.strokeRect(margin, margin, cw, ch);

  ctx.strokeStyle = NET_COLOR;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(margin, h / 2);
  ctx.lineTo(w - margin, h / 2);
  ctx.stroke();

  ctx.strokeStyle = LINE_COLOR;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  const attackOffset = ch * 0.25;
  ctx.beginPath();
  ctx.moveTo(margin, h / 2 - attackOffset);
  ctx.lineTo(w - margin, h / 2 - attackOffset);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(margin, h / 2 + attackOffset);
  ctx.lineTo(w - margin, h / 2 + attackOffset);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = LINE_COLOR;
  ctx.lineWidth = 0.5;
  ctx.globalAlpha = 0.3;
  for (let i = 1; i < 3; i++) {
    const x = margin + (cw / 3) * i;
    ctx.beginPath();
    ctx.moveTo(x, margin);
    ctx.lineTo(x, h - margin);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = `bold ${Math.max(10, w / 28)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(topLabel, w / 2, margin + 14);
  ctx.fillText(bottomLabel, w / 2, h - 6);

  // Zone labels (faint)
  const zonePositions = [
    { z: '4', x: margin + cw / 6,     y: h / 2 + attackOffset / 2 },
    { z: '3', x: margin + cw / 2,     y: h / 2 + attackOffset / 2 },
    { z: '2', x: margin + cw * 5 / 6, y: h / 2 + attackOffset / 2 },
    { z: '5', x: margin + cw / 6,     y: h - margin - attackOffset / 2 },
    { z: '6', x: margin + cw / 2,     y: h - margin - attackOffset / 2 },
    { z: '1', x: margin + cw * 5 / 6, y: h - margin - attackOffset / 2 },
  ];
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.font = `bold ${Math.max(11, w / 22)}px sans-serif`;
  zonePositions.forEach(({ z, x, y }) => ctx.fillText(z, x, y));
}

// Draw a single arrow from (sx,sy) to (ex,ey) with arrowhead
function drawArrow(ctx, sx, sy, ex, ey, color, lineWidth) {
  const angle = Math.atan2(ey - sy, ex - sx);
  const headLen = Math.max(10, lineWidth * 3.5);

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 1;

  // Shaft
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  // Arrowhead
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - headLen * Math.cos(angle - 0.42), ey - headLen * Math.sin(angle - 0.42));
  ctx.lineTo(ex - headLen * Math.cos(angle + 0.42), ey - headLen * Math.sin(angle + 0.42));
  ctx.closePath();
  ctx.fill();
}

// Extract start+end from a drawing. startPt = first point of first path.
// Drawings made on a flipped court are mirrored back so the opponent always attacks downward.
function extractArrow(rawDrawing) {
  const drawing = normalizeDrawing(rawDrawing);
  const firstPath = drawing.paths?.[0];
  if (!firstPath || firstPath.points.length === 0) return null;
  const startPt = firstPath.points[0];
  const endPt   = drawing.endPoint;
  if (!startPt || !endPt) return null;
  return { startPt, endPt };
}

// Group arrows that share similar direction + end position into clusters.
function clusterArrows(drawings, w, h) {
  const arrows = drawings.map(extractArrow).filter(Boolean);
  if (arrows.length === 0) return [];

  const used = new Set();
  const groups = [];
  const threshold = Math.min(w, h) * 0.15;
  const cosThresh = Math.cos(Math.PI / 9); // 20-degree cone

  for (let i = 0; i < arrows.length; i++) {
    if (used.has(i)) continue;
    const group = [i];
    used.add(i);

    const a = arrows[i];
    const dax = a.endPt.x - a.startPt.x;
    const day = a.endPt.y - a.startPt.y;
    const lenA = Math.sqrt(dax * dax + day * day);

    for (let j = i + 1; j < arrows.length; j++) {
      if (used.has(j)) continue;
      const b = arrows[j];
      const dbx = b.endPt.x - b.startPt.x;
      const dby = b.endPt.y - b.startPt.y;
      const lenB = Math.sqrt(dbx * dbx + dby * dby);

      const dotNorm = (lenA > 0 && lenB > 0)
        ? (dax * dbx + day * dby) / (lenA * lenB)
        : 1;

      const endDistPx = Math.sqrt(
        ((a.endPt.x - b.endPt.x) * w) ** 2 +
        ((a.endPt.y - b.endPt.y) * h) ** 2
      );

      if (dotNorm >= cosThresh && endDistPx < threshold) {
        group.push(j);
        used.add(j);
      }
    }

    const avgStart = {
      x: group.reduce((s, idx) => s + arrows[idx].startPt.x, 0) / group.length,
      y: group.reduce((s, idx) => s + arrows[idx].startPt.y, 0) / group.length,
    };
    const avgEnd = {
      x: group.reduce((s, idx) => s + arrows[idx].endPt.x, 0) / group.length,
      y: group.reduce((s, idx) => s + arrows[idx].endPt.y, 0) / group.length,
    };
    groups.push({ count: group.length, avgStart, avgEnd });
  }

  return groups;
}

export function generateArrows(ctx, drawings, w, h) {
  if (!drawings || drawings.length === 0) return;

  const clusters = clusterArrows(drawings, w, h);

  // Draw thin orange singles first, then bold red on top
  const singles  = clusters.filter(c => c.count === 1);
  const repeated = clusters.filter(c => c.count >= 2);

  singles.forEach(c => {
    const sx = c.avgStart.x * w;
    const sy = c.avgStart.y * h;
    const ex = c.avgEnd.x * w;
    const ey = c.avgEnd.y * h;
    drawArrow(ctx, sx, sy, ex, ey, '#f97316', 2);
  });

  repeated.forEach(c => {
    const sx = c.avgStart.x * w;
    const sy = c.avgStart.y * h;
    const ex = c.avgEnd.x * w;
    const ey = c.avgEnd.y * h;
    drawArrow(ctx, sx, sy, ex, ey, '#ef4444', 5);

    // Count badge at endpoint
    ctx.fillStyle = 'rgba(239,68,68,0.95)';
    ctx.beginPath();
    ctx.arc(ex, ey, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(c.count), ex, ey);
  });
}

// 🏐 where the ball landed, for annotated drawings (normalized to opponent-on-top)
export function drawBallLandings(ctx, drawings, w, h) {
  drawings.forEach(raw => {
    const pt = normalizeDrawing(raw).ballLanding;
    if (!pt) return;
    ctx.save();
    ctx.fillStyle = 'rgba(251,191,36,0.25)';
    ctx.beginPath(); ctx.arc(pt.x * w, pt.y * h, 11, 0, Math.PI * 2); ctx.fill();
    ctx.font = '16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🏐', pt.x * w, pt.y * h);
    ctx.restore();
  });
}
