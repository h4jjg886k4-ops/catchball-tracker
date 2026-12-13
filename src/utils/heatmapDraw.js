// Canvas drawing for the attack heatmaps (live heatmap and the Scouting tab).
// Drawings are normalized first, so the side at the bottom is always my / the analyzed team.
import { normalizeDrawing } from './courtOrientation';
import { attackShape } from './drawingGeometry';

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

// Arrowhead at the end of a polyline (pixel coords)
function arrowHead(ctx, from, to, size, color) {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(to[0], to[1]);
  ctx.lineTo(to[0] - size * Math.cos(angle - 0.42), to[1] - size * Math.sin(angle - 0.42));
  ctx.lineTo(to[0] - size * Math.cos(angle + 0.42), to[1] - size * Math.sin(angle + 0.42));
  ctx.closePath();
  ctx.fill();
}

// One drawn shape: every stroke as drawn, the arrowhead on the last one
export function drawShape(ctx, shape, w, h, { color, width, dash = null }) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash);
  for (const pts of shape.strokes) {
    ctx.beginPath();
    pts.forEach((p, k) => (k ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const last = shape.strokes[shape.strokes.length - 1];
  // aim the head along the last ~5% of the line, not the last tiny jitter
  const end = last[last.length - 1];
  let k = last.length - 2;
  while (k > 0 && Math.hypot(last[k].x - end.x, last[k].y - end.y) < 0.05) k--;
  arrowHead(ctx, [last[k].x * w, last[k].y * h], [end.x * w, end.y * h], Math.max(10, width * 3.5), color);
  ctx.restore();
}

// Group shapes that go the same way and end close together
function clusterShapes(shapes, w, h) {
  const used = new Set();
  const groups = [];
  const threshold = Math.min(w, h) * 0.15;
  const cosThresh = Math.cos(Math.PI / 9); // 20-degree cone
  const dir = s => ({ x: s.end.x - s.start.x, y: s.end.y - s.start.y });
  for (let i = 0; i < shapes.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const group = [shapes[i]];
    const a = dir(shapes[i]), la = Math.hypot(a.x, a.y);
    for (let j = i + 1; j < shapes.length; j++) {
      if (used.has(j)) continue;
      const b = dir(shapes[j]), lb = Math.hypot(b.x, b.y);
      const cos = la > 0 && lb > 0 ? (a.x * b.x + a.y * b.y) / (la * lb) : 1;
      const endDistPx = Math.hypot((shapes[i].end.x - shapes[j].end.x) * w, (shapes[i].end.y - shapes[j].end.y) * h);
      if (cos >= cosThresh && endDistPx < threshold) { group.push(shapes[j]); used.add(j); }
    }
    groups.push(group);
  }
  return groups;
}

export const ARROW_STYLE = {
  single:   { color: '#f97316', width: 2.5 },
  repeated: { color: '#ef4444', width: 4.5 },
};

// Tips over the block: dashed, in purple
export const TIP_STYLE = {
  single:   { color: '#c084fc', width: 2.5, dash: [7, 5] },
  repeated: { color: '#a855f7', width: 4.5, dash: [9, 6] },
};

// Drawings without an attackType (all older ones) count as hits
export const isTip = d => d?.attackType === 'tip';

// Count badge near the average end of a repeated group — set back along the line
// so it never hides under the 🏐 drawn at the end
function countBadge(ctx, group, w, h, color) {
  const avg = k => group.reduce((n, s) => n + s[k].x, 0) / group.length * w;
  const avgY = k => group.reduce((n, s) => n + s[k].y, 0) / group.length * h;
  const sx = avg('start'), sy = avgY('start'), tx = avg('end'), ty = avgY('end');
  const len = Math.hypot(tx - sx, ty - sy) || 1;
  const back = Math.min(26, len / 2);
  const ex = tx - (tx - sx) / len * back, ey = ty - (ty - sy) / len * back;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(ex, ey, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(group.length), ex, ey);
  ctx.restore();
}

// Every drawing as the line that was drawn (to the 🏐 when placed). Similar
// directions are drawn thicker with a count; hits orange / red, tips dashed purple.
export function generateArrows(ctx, drawings, w, h) {
  drawGroup(ctx, (drawings || []).filter(d => !isTip(d)), w, h, ARROW_STYLE);
  drawGroup(ctx, (drawings || []).filter(isTip), w, h, TIP_STYLE);
}

function drawGroup(ctx, drawings, w, h, style) {
  const shapes = drawings.map(attackShape).filter(Boolean);
  if (!shapes.length) return;
  const groups = clusterShapes(shapes, w, h);
  groups.filter(g => g.length === 1).forEach(([s]) => drawShape(ctx, s, w, h, style.single));
  groups.filter(g => g.length > 1).forEach(g => {
    g.forEach(s => drawShape(ctx, s, w, h, style.repeated));
    countBadge(ctx, g, w, h, style.repeated.color);
  });
}

// 🏐 where the ball landed: a bright ring so it reads on the dark court
export function drawBallAt(ctx, pt, w, h, r = 10) {
  const x = pt.x * w, y = pt.y * h;
  ctx.save();
  // dark disc + thick yellow ring around the emoji, so it stands out on any line or court colour
  ctx.fillStyle = '#0f172a';
  ctx.beginPath(); ctx.arc(x, y, r + 1, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r + 1, 0, Math.PI * 2); ctx.stroke();
  ctx.font = `${Math.round(r * 1.4)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🏐', x, y + 1);
  ctx.restore();
}

export function drawBallLandings(ctx, drawings, w, h) {
  (drawings || []).forEach(raw => {
    const pt = normalizeDrawing(raw)?.ballLanding;
    if (pt) drawBallAt(ctx, pt, w, h);
  });
}

// Small dots where my players stood on the given drawings (red when tagged with an error)
export function drawDefenceDots(ctx, players, w, h) {
  ctx.save();
  for (const p of players) {
    ctx.fillStyle = p.errors.length ? '#ef4444' : '#60a5fa';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// One rally's board at full size: the line, the 🏐 and the players with their numbers and tags
export function drawRally(ctx, raw, { w, h, top, bottom, players = [], roster = [], tagLabel = () => '' }) {
  ctx.clearRect(0, 0, w, h);
  drawCourtBase(ctx, w, h, top, bottom);
  const shape = attackShape(raw);
  if (shape) drawShape(ctx, shape, w, h, { color: '#f97316', width: 3.5 });
  const ball = normalizeDrawing(raw)?.ballLanding;
  if (ball) drawBallAt(ctx, ball, w, h, 12);
  ctx.save();
  for (const p of players) {
    const x = p.x * w, y = p.y * h, tagged = p.errors.length > 0;
    ctx.fillStyle = tagged ? '#7f1d1d' : '#1d4ed8';
    ctx.strokeStyle = tagged ? '#ef4444' : '#bfdbfe';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(roster.find(r => r.id === p.playerId)?.number ?? ''), x, y);
    const tags = [...p.errors.map(tagLabel), ...(p.positive ? ['✓'] : [])].filter(Boolean);
    if (tags.length) {
      ctx.font = 'bold 10px sans-serif';
      const text = tags.join(' · ');
      const tw = ctx.measureText(text).width + 8;
      ctx.fillStyle = tagged ? '#dc2626' : '#16a34a';
      ctx.fillRect(x - tw / 2, y + 19, tw, 14);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, x, y + 26);
    }
  }
  ctx.restore();
}
