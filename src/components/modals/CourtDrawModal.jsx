import React, { useRef, useEffect, useState, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Undo2, Trash2, Check, ArrowUpDown, X, Tag } from 'lucide-react';
import { useMatch } from '../../context/MatchContext';
import { useLanguage } from '../../context/LanguageContext';
import { COURT_ORIENTATION, isFlipped, mirrorPaths, mirrorPoint } from '../../utils/courtOrientation';
import {
  PLAYER_ERROR_TYPES, defaultPlayerPositions, EXCELLENT_DEFENCE, DEFENCE_ZONES, zoneForPoint, zoneLabel,
} from '../../utils/courtAnnotations';
import { sideLabelsFor } from '../../utils/teamLabels';

const COURT_COLOR = '#1a3a5c';
const LINE_COLOR = '#93c5fd';
const NET_COLOR = '#fbbf24';
const DRAW_COLOR = '#ff6b35';
const DRAW_WIDTH = 3;
const ATTACK_END_COLOR = '#ef4444';
const DRAG_THRESHOLD_PX = 6;
const COURT_MARGIN_PX = 20;            // must match drawCourt()
const PLAYER_RADIUS_PX = 22;           // half the w-11 circle
const BALL_PARKED = { x: 0.92, y: 0.05 }; // ball waits in the corner until dragged

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Player circles stay wholly inside the court lines; the ball may land just outside them
function markerBounds(kind, rect) {
  if (kind === 'ball') return { x0: 0.02, x1: 0.98, y0: 0.02, y1: 0.98 };
  const inset = COURT_MARGIN_PX + PLAYER_RADIUS_PX;
  const mx = inset / rect.width, my = inset / rect.height;
  return { x0: mx, x1: 1 - mx, y0: my, y1: 1 - my };
}

// Dashed arrow from the attack start to where the ball landed
function drawBallArrow(ctx, from, to, w, h) {
  const sx = from.x * w, sy = from.y * h, ex = to.x * w, ey = to.y * h;
  ctx.save();
  ctx.strokeStyle = '#fbbf24';
  ctx.fillStyle = '#fbbf24';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([8, 6]);
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.setLineDash([]);
  const a = Math.atan2(ey - sy, ex - sx), L = 13;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - L * Math.cos(a - 0.4), ey - L * Math.sin(a - 0.4));
  ctx.lineTo(ex - L * Math.cos(a + 0.4), ey - L * Math.sin(a + 0.4));
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawBallMarker(ctx, pt, w, h) {
  ctx.save();
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🏐', pt.x * w, pt.y * h);
  ctx.restore();
}

// Burn the player circles into the saved snapshot (they're HTML on screen, not canvas)
function drawPlayerMarkers(ctx, w, h, markers) {
  markers.forEach(({ x, y, number, tagged }) => {
    ctx.fillStyle = tagged ? '#7f1d1d' : '#1d4ed8';
    ctx.strokeStyle = tagged ? '#ef4444' : '#bfdbfe';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x * w, y * h, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), x * w, y * h);
  });
}

// flipped: my team on top, opponent at the bottom — mirrors labels and zone numbers vertically
function drawCourt(ctx, w, h, labels, flipped = false) {
  ctx.fillStyle = COURT_COLOR;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = LINE_COLOR;
  ctx.lineWidth = 2;
  const margin = 20;
  const cw = w - margin * 2;
  const ch = h - margin * 2;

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

  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = `bold ${Math.max(10, w / 25)}px sans-serif`;
  ctx.textAlign = 'center';
  const topLabelY = margin + 14;
  const bottomLabelY = h - margin - 6;
  ctx.fillText(labels.opponent, w / 2, flipped ? bottomLabelY : topLabelY);
  ctx.fillText(labels.home, w / 2, flipped ? topLabelY : bottomLabelY);

  const zoneLabels = [
    { z: '4', x: margin + cw / 6, y: h / 2 + attackOffset / 2 },
    { z: '3', x: margin + cw / 2, y: h / 2 + attackOffset / 2 },
    { z: '2', x: margin + cw * 5 / 6, y: h / 2 + attackOffset / 2 },
    { z: '5', x: margin + cw / 6, y: h - margin - (ch * 0.25) / 2 },
    { z: '6', x: margin + cw / 2, y: h - margin - (ch * 0.25) / 2 },
    { z: '1', x: margin + cw * 5 / 6, y: h - margin - (ch * 0.25) / 2 },
  ];
  ctx.font = `bold ${Math.max(11, w / 22)}px sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  zoneLabels.forEach(({ z, x, y }) => {
    ctx.fillText(z, x, flipped ? h - y : y);
  });
}

function drawPaths(ctx, paths, w, h) {
  paths.forEach(path => {
    if (path.points.length < 2) return;
    ctx.strokeStyle = DRAW_COLOR;
    ctx.lineWidth = DRAW_WIDTH;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(path.points[0].x * w, path.points[0].y * h);
    path.points.slice(1).forEach(pt => ctx.lineTo(pt.x * w, pt.y * h));
    ctx.stroke();

    if (path.points.length >= 2) {
      const last = path.points[path.points.length - 1];
      const prev = path.points[path.points.length - 2];
      const angle = Math.atan2(
        (last.y - prev.y) * h,
        (last.x - prev.x) * w
      );
      const ax = last.x * w;
      const ay = last.y * h;
      const arrowLen = 12;
      ctx.fillStyle = ATTACK_END_COLOR;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - arrowLen * Math.cos(angle - 0.4), ay - arrowLen * Math.sin(angle - 0.4));
      ctx.lineTo(ax - arrowLen * Math.cos(angle + 0.4), ay - arrowLen * Math.sin(angle + 0.4));
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = ATTACK_END_COLOR;
      ctx.beginPath();
      ctx.arc(ax, ay, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export default function CourtDrawModal() {
  const { state, dispatch } = useMatch();
  const { t } = useLanguage();
  const { showCourtDraw, currentMatch, pendingCourtDraw } = state;
  const canvasRef = useRef(null);
  const [paths, setPaths] = useState([]);
  const [currentPath, setCurrentPath] = useState(null);
  const [isEraser, setIsEraser] = useState(false);

  const score = pendingCourtDraw?.score;
  const isBlockingMistake = pendingCourtDraw?.eventType === 'block_mistake';
  // Player annotations only on the manual "+1 opponent" popup
  const isManual = pendingCourtDraw?.eventType === 'manual';
  // ⛔ Defence error opens the same board with the error pre-tagged on the player
  const preTag = pendingCourtDraw?.preTag ?? null;
  const isAnnotation = isManual || !!preTag;
  const sideLabels = sideLabelsFor(currentMatch, t);
  const courtLabels = { opponent: sideLabels.opponent.toLocaleUpperCase(), home: sideLabels.home.toLocaleUpperCase() };
  const flipped = isFlipped(currentMatch?.courtOrientation);

  // The modal mounts fresh each time it opens, so initial state = current rotation
  const players = currentMatch?.homeTeam.players ?? [];
  const drawSet = currentMatch?.sets[pendingCourtDraw?.setIndex ?? currentMatch?.currentSetIndex];
  const [playerPos, setPlayerPos]       = useState(() => defaultPlayerPositions(drawSet?.rotation, flipped));
  const [movedAny, setMovedAny]         = useState(false);
  const [playerErrors, setPlayerErrors] = useState(() => (preTag ? [preTag] : [])); // [{ playerId, errorType }]
  const [panelFor, setPanelFor]         = useState(() => preTag?.playerId ?? null);  // player whose error panel is open
  const [positives, setPositives]       = useState([]);    // [{ playerId, type, position, zone }] — raw canvas coords
  const [pickDefenceFor, setPickDefenceFor] = useState(null); // waiting for "where was the defence made?"
  const [ball, setBall]                 = useState(null);  // { x, y } once the 🏐 has been placed
  const dragRef = useRef(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    ctx.clearRect(0, 0, w, h);
    drawCourt(ctx, w, h, courtLabels, flipped);
    drawPaths(ctx, paths, w, h);
    if (currentPath && currentPath.points.length > 1) {
      drawPaths(ctx, [currentPath], w, h);
    }
    const attackStart = paths[0]?.points[0];
    if (ball && attackStart) drawBallArrow(ctx, attackStart, ball, w, h);
  }, [paths, currentPath, courtLabels.opponent, courtLabels.home, flipped, ball]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  useEffect(() => {
    if (showCourtDraw) {
      setPaths([]);
      setCurrentPath(null);
    }
  }, [showCourtDraw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const container = canvas.parentElement;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
      redraw();
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [showCourtDraw, redraw]);

  function getPos(e) {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
    };
  }

  function onStart(e) {
    e.preventDefault();
    // Picking where an excellent defence was made: the tap marks the spot, no drawing
    if (pickDefenceFor) {
      const pos = getPos(e);
      setDefenceLocation(pickDefenceFor, pos, zoneForPoint(flipped ? mirrorPoint(pos) : pos));
      return;
    }
    setPanelFor(null);
    if (isEraser) {
      const pos = getPos(e);
      const canvas = canvasRef.current;
      const thresh = 20 / canvas.width;
      setPaths(prev => prev.filter(path =>
        !path.points.some(pt => Math.hypot(pt.x - pos.x, pt.y - pos.y) < thresh)
      ));
      return;
    }
    setCurrentPath({ points: [getPos(e)] });
  }

  function onMove(e) {
    e.preventDefault();
    if (!currentPath && !isEraser) return;
    const pos = getPos(e);
    if (isEraser) {
      const canvas = canvasRef.current;
      const thresh = 20 / canvas.width;
      setPaths(prev => prev.filter(path =>
        !path.points.some(pt => Math.hypot(pt.x - pos.x, pt.y - pos.y) < thresh)
      ));
      return;
    }
    setCurrentPath(prev => prev ? { points: [...prev.points, pos] } : null);
  }

  function onEnd(e) {
    e.preventDefault();
    if (!currentPath) return;
    if (currentPath.points.length > 1) {
      setPaths(prev => [...prev, currentPath]);
    }
    setCurrentPath(null);
  }

  // ── Draggable markers (player circles + ball) ───────────────────────────
  // The offset between finger and marker centre is kept for the whole drag, the
  // marker is moved straight in the DOM once per animation frame, and React
  // state is only updated on release — so the board doesn't re-render per move.
  function onMarkerPointerDown(e) {
    const el = e.currentTarget;
    e.preventDefault();
    e.stopPropagation();
    el.setPointerCapture?.(e.pointerId);
    const r = el.getBoundingClientRect();
    dragRef.current = {
      kind: el.dataset.kind, id: el.dataset.id, el, pointerId: e.pointerId,
      offX: e.clientX - (r.left + r.width / 2), offY: e.clientY - (r.top + r.height / 2),
      sx: e.clientX, sy: e.clientY, moved: false, pos: null, raf: 0,
    };
  }

  function onMarkerPointerMove(e) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < DRAG_THRESHOLD_PX) return;
    d.moved = true;
    const rect = canvasRef.current.getBoundingClientRect();   // fresh each move (scroll / rotate safe)
    const b = markerBounds(d.kind, rect);
    d.pos = {
      x: clamp((e.clientX - d.offX - rect.left) / rect.width, b.x0, b.x1),
      y: clamp((e.clientY - d.offY - rect.top) / rect.height, b.y0, b.y1),
    };
    if (!d.raf) {
      d.raf = requestAnimationFrame(() => {
        d.raf = 0;
        d.el.style.left = `${d.pos.x * 100}%`;
        d.el.style.top  = `${d.pos.y * 100}%`;
      });
    }
  }

  function onMarkerPointerUp(e) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    if (d.moved && d.pos) {
      if (d.kind === 'ball') {
        setBall(d.pos);
      } else {
        setPlayerPos(prev => ({ ...prev, [d.id]: d.pos }));
        setMovedAny(true);
      }
    } else if (d.kind === 'player') {
      setPanelFor(cur => (cur === d.id ? null : d.id));   // a tap opens the error panel
    }
  }

  function onMarkerPointerCancel() {
    const d = dragRef.current;
    if (d?.raf) cancelAnimationFrame(d.raf);
    dragRef.current = null;
  }

  // Excellent defence: separate from errors (a player can have both on one point)
  function toggleExcellentDefence(playerId) {
    if (positives.some(p => p.playerId === playerId && p.type === EXCELLENT_DEFENCE)) {
      setPositives(prev => prev.filter(p => !(p.playerId === playerId && p.type === EXCELLENT_DEFENCE)));
      setPickDefenceFor(null);
    } else {
      setPositives(prev => [...prev, { playerId, type: EXCELLENT_DEFENCE, position: null, zone: null }]);
      setPickDefenceFor(playerId);
    }
  }

  function setDefenceLocation(playerId, position, zone) {
    setPositives(prev => prev.map(p => (p.playerId === playerId && p.type === EXCELLENT_DEFENCE ? { ...p, position, zone } : p)));
    setPickDefenceFor(null);
  }

  function pickZone(playerId, zone) {
    const c = zone.center;   // zone centres assume my team at the bottom
    setDefenceLocation(playerId, flipped ? mirrorPoint(c) : { ...c }, zone.id);
  }

  function toggleError(playerId, errorType) {
    setPlayerErrors(prev => prev.some(e => e.playerId === playerId && e.errorType === errorType)
      ? prev.filter(e => !(e.playerId === playerId && e.errorType === errorType))
      : [...prev, { playerId, errorType }]);
  }

  // Mirror any lines already drawn so they stay on the same spot of the court
  function handleFlip() {
    setPaths(prev => mirrorPaths(prev));
    setCurrentPath(null);
    setPlayerPos(prev => Object.fromEntries(Object.entries(prev).map(([id, pt]) => [id, mirrorPoint(pt)])));
    setBall(prev => (prev ? mirrorPoint(prev) : prev));
    setPositives(prev => prev.map(p => (p.position ? { ...p, position: mirrorPoint(p.position) } : p)));
    dispatch({
      type: 'SET_COURT_ORIENTATION',
      orientation: flipped ? COURT_ORIENTATION.NORMAL : COURT_ORIENTATION.FLIPPED,
    });
  }

  function handleSave() {
    const canvas = canvasRef.current;
    if (isAnnotation) {
      drawPlayerMarkers(canvas.getContext('2d'), canvas.width, canvas.height,
        Object.entries(playerPos).map(([id, pt]) => ({
          ...pt,
          number: players.find(p => p.id === id)?.number ?? '',
          tagged: playerErrors.some(e => e.playerId === id),
        })));
      if (ball) drawBallMarker(canvas.getContext('2d'), ball, canvas.width, canvas.height);
    }
    const imageData = canvas.toDataURL('image/png');
    const lastPath = paths[paths.length - 1];
    // A placed ball is the arrow end (with or without a drawn line)
    const endPoint = ball ?? lastPath?.points[lastPath.points.length - 1] ?? null;
    const startPoint = paths[0]?.points[0] || null;
    // Generate ID here so syncDispatch can reference the same ID to save imageData
    // to the drawings sub-collection before the reducer stores the drawing in state.
    const id = uuidv4();
    // Positions are saved only if the coach moved someone (all on-court players, raw canvas coords)
    const annotations = isAnnotation ? {
      playerPositions: movedAny ? Object.entries(playerPos).map(([playerId, pt]) => ({ playerId, x: pt.x, y: pt.y })) : [],
      playerErrors,
      playerPositive: positives,
      ...(ball ? { ballLanding: ball } : {}),
    } : {};
    dispatch({ type: 'SAVE_ATTACK_DRAWING', id, paths, startPoint, endPoint, flipped, imageData, ...annotations });
  }

  function handleSkip() {
    dispatch({ type: 'SKIP_ATTACK_DRAWING' });
  }

  if (!showCourtDraw) return null;

  return (
    <div className="safe-screen fixed inset-0 z-50 flex flex-col bg-slate-900 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-800 border-b border-slate-700 flex-shrink-0">
        <div>
          <div className={`font-bold text-sm flex items-center gap-2 ${isBlockingMistake ? 'text-amber-400' : 'text-red-400'}`}>
            <span className={`w-2 h-2 rounded-full animate-pulse ${isBlockingMistake ? 'bg-amber-400' : 'bg-red-400'}`}></span>
            {isBlockingMistake ? t('blockingMistakeEvent') : t('opponentScored')}
          </div>
          {score && (
            <div className="text-slate-400 text-xs mt-0.5">
              {t('score')}: {score.home} – {score.opponent}
            </div>
          )}
        </div>
        <button
          className="text-slate-400 hover:text-white px-3 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-sm transition-colors"
          onClick={handleSkip}
        >
          {t('skip')}
        </button>
      </div>

      {/* Instruction + flip toggle */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 flex-shrink-0">
        <span className="text-slate-400 text-xs min-w-0">
          {isAnnotation ? (
            <>
              <span className="flex items-center gap-1 text-amber-300 font-semibold text-[13px]">
                <Tag size={13} className="flex-shrink-0" /> {t('tapPlayerToTag')}
              </span>
              <span className="block text-slate-400">{t('annotateDragHint')}</span>
            </>
          ) : isBlockingMistake ? t('drawBlockingHint') : t('drawAttackHint')}
        </span>
        <button
          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold flex-shrink-0 transition-colors active:scale-95 ${
            flipped
              ? 'bg-indigo-900/70 border-indigo-600 text-indigo-200'
              : 'bg-slate-700 border-slate-600 text-slate-200 hover:bg-slate-600'
          }`}
          onClick={handleFlip}
          title={t('flipCourt')}
          aria-label={t('flipCourt')}
        >
          <ArrowUpDown size={13} />
          {flipped ? t('sideAtTop', { team: sideLabels.home }) : t('sideAtBottom', { team: sideLabels.home })}
        </button>
      </div>

      {/* Canvas */}
      <div className="flex-1 relative overflow-hidden mx-2 mb-2 rounded-xl border border-slate-700">
        <canvas
          ref={canvasRef}
          className={`w-full h-full ${isEraser ? 'cursor-cell' : 'cursor-crosshair'}`}
          onMouseDown={onStart}
          onMouseMove={onMove}
          onMouseUp={onEnd}
          onTouchStart={onStart}
          onTouchMove={onMove}
          onTouchEnd={onEnd}
        />

        {/* Draggable / tappable player circles (manual +1 only) */}
        {isAnnotation && Object.entries(playerPos).map(([playerId, pt]) => {
          const player = players.find(p => p.id === playerId);
          if (!player) return null;
          const tags = playerErrors.filter(e => e.playerId === playerId);
          const greatDef = positives.find(p => p.playerId === playerId && p.type === EXCELLENT_DEFENCE);
          const open = panelFor === playerId;
          return (
            <button
              key={playerId}
              type="button"
              className={`absolute w-11 h-11 -ml-[22px] -mt-[22px] rounded-full border-2 flex items-center justify-center text-sm font-black text-white shadow-lg select-none ${
                tags.length ? 'bg-red-900 border-red-500' : open ? 'bg-blue-600 border-white' : 'bg-blue-700 border-blue-200'
              }`}
              style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%`, touchAction: 'none' }}
              dir="ltr"
              data-kind="player"
              data-id={playerId}
              aria-label={`#${player.number} ${player.name} — ${t('tapPlayerToTag')}`}
              onPointerDown={onMarkerPointerDown}
              onPointerMove={onMarkerPointerMove}
              onPointerUp={onMarkerPointerUp}
              onPointerCancel={onMarkerPointerCancel}
            >
              {player.number}
              {/* tag badge = "tap me" */}
              <span className={`absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full border border-white flex items-center justify-center ${
                tags.length ? 'bg-red-500' : 'bg-amber-500'
              }`}>
                <Tag size={10} strokeWidth={3} />
              </span>
              {(tags.length > 0 || greatDef) && (
                <span className="absolute top-full mt-0.5 left-1/2 -translate-x-1/2 flex gap-0.5 pointer-events-none">
                  {greatDef && (
                    <span className="px-1 rounded bg-green-600 text-[9px] leading-[14px] font-bold whitespace-nowrap">
                      {t('excellentDefShort')}
                    </span>
                  )}
                  {tags.map(tg => (
                    <span key={tg.errorType} className="px-1 rounded bg-red-600 text-[9px] leading-[14px] font-bold whitespace-nowrap">
                      {t(PLAYER_ERROR_TYPES.find(p => p.type === tg.errorType)?.shortKey ?? 'errorsLabel')}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}

        {/* Where each excellent defence was made */}
        {isAnnotation && positives.filter(p => p.position).map(p => (
          <span
            key={`def-${p.playerId}`}
            className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-green-500 border-2 border-white pointer-events-none"
            style={{ left: `${p.position.x * 100}%`, top: `${p.position.y * 100}%` }}
          />
        ))}

        {/* Ball marker: drag it to where the ball landed / went out */}
        {isAnnotation && (
          <button
            type="button"
            className={`absolute w-10 h-10 -ml-5 -mt-5 rounded-full flex items-center justify-center text-2xl select-none ${
              ball ? 'bg-yellow-400/20 ring-2 ring-yellow-400' : 'bg-slate-800/80 border-2 border-dashed border-slate-300 animate-pulse'
            }`}
            style={{ left: `${(ball ?? BALL_PARKED).x * 100}%`, top: `${(ball ?? BALL_PARKED).y * 100}%`, touchAction: 'none' }}
            data-kind="ball"
            data-id="ball"
            aria-label={t('ballMarkerHint')}
            title={t('ballMarkerHint')}
            onPointerDown={onMarkerPointerDown}
            onPointerMove={onMarkerPointerMove}
            onPointerUp={onMarkerPointerUp}
            onPointerCancel={onMarkerPointerCancel}
          >
            🏐
          </button>
        )}
      </div>

      {/* Error panel for the tapped player */}
      {isAnnotation && panelFor && (() => {
        const player = players.find(p => p.id === panelFor);
        const greatDef = positives.find(p => p.playerId === panelFor && p.type === EXCELLENT_DEFENCE);
        const picking = pickDefenceFor === panelFor;
        // While picking a spot, keep my half of the court visible and tappable
        const atTop = picking && !flipped;
        return (
          <div className={`absolute inset-x-2 z-20 rounded-2xl border border-amber-600/70 bg-slate-800 p-3 shadow-2xl animate-slide-up ${atTop ? 'top-[calc(env(safe-area-inset-top)+0.5rem)]' : 'bottom-[calc(env(safe-area-inset-bottom)+0.5rem)]'}`}>
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-9 h-9 rounded-full bg-blue-700 border-2 border-blue-200 flex items-center justify-center text-white font-black flex-shrink-0" dir="ltr">
                  {player?.number}
                </span>
                <div className="min-w-0">
                  <div className="text-white font-bold truncate">{player?.name}</div>
                  <div className="text-slate-400 text-xs">{t('markErrorsFor')}</div>
                </div>
              </div>
              <button
                type="button"
                className="w-10 h-10 rounded-xl bg-slate-700 hover:bg-slate-600 flex items-center justify-center text-slate-200 flex-shrink-0"
                onClick={() => { setPanelFor(null); setPickDefenceFor(null); }}
                aria-label={t('closeBtn')}
              >
                <X size={20} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {PLAYER_ERROR_TYPES.map(({ type, labelKey }) => {
                const on = playerErrors.some(e => e.playerId === panelFor && e.errorType === type);
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={on}
                    className={`min-h-[56px] px-2 py-2 rounded-xl border-2 text-sm font-bold leading-tight flex flex-col items-center justify-center gap-0.5 transition-colors active:scale-95 ${
                      on ? 'bg-red-700 border-red-400 text-white' : 'bg-slate-700 border-slate-600 text-slate-100 hover:bg-slate-600'
                    }`}
                    onClick={() => toggleError(panelFor, type)}
                  >
                    {on && <Check size={16} />}
                    {t(labelKey)}
                  </button>
                );
              })}
            </div>

            {/* Positive tag — separate from the red error toggles */}
            <button
              type="button"
              aria-pressed={!!greatDef}
              className={`w-full mt-2 min-h-[52px] px-3 rounded-xl border-2 text-sm font-bold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] ${
                greatDef ? 'bg-green-700 border-green-400 text-white' : 'bg-slate-700 border-green-800 text-green-300 hover:bg-slate-600'
              }`}
              onClick={() => toggleExcellentDefence(panelFor)}
            >
              <Check size={16} /> {t('excellentDefence')}
              {greatDef?.zone && <span className="font-normal opacity-90">· {zoneLabel(greatDef.zone, t)}</span>}
            </button>

            {greatDef && (
              <div className="mt-2 rounded-xl bg-slate-900/60 border border-green-900 p-2">
                <div className="text-green-300 text-sm font-semibold">{t('whereWasDefence')}</div>
                <div className="text-slate-400 text-xs mb-2">{picking ? t('tapCourtOrZone') : t('changeDefenceSpot')}</div>
                <div className="grid grid-cols-5 gap-1.5 mb-1.5">
                  {DEFENCE_ZONES.filter(z => z.labelKey).map(z => (
                    <button
                      key={z.id}
                      type="button"
                      className={`min-h-[44px] rounded-lg text-sm font-semibold border ${
                        greatDef.zone === z.id ? 'bg-green-700 border-green-400 text-white' : 'bg-slate-700 border-slate-600 text-slate-100'
                      }`}
                      onClick={() => pickZone(panelFor, z)}
                    >
                      {t(z.labelKey)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-6 gap-1.5" dir="ltr">
                  {DEFENCE_ZONES.filter(z => !z.labelKey).map(z => (
                    <button
                      key={z.id}
                      type="button"
                      className={`min-h-[44px] rounded-lg text-sm font-bold border ${
                        greatDef.zone === z.id ? 'bg-green-700 border-green-400 text-white' : 'bg-slate-700 border-slate-600 text-slate-100'
                      }`}
                      onClick={() => pickZone(panelFor, z)}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>
                {!picking && (
                  <button type="button" className="mt-1.5 text-xs text-green-400 underline" onClick={() => setPickDefenceFor(panelFor)}>
                    {t('tapCourtAgain')}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 pb-4 flex-shrink-0 gap-3">
        <div className="flex gap-2">
          <button
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
              !isEraser ? 'bg-blue-700 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
            }`}
            onClick={() => setIsEraser(false)}
          >
            {t('drawTool')}
          </button>
          <button
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
              isEraser ? 'bg-orange-700 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
            }`}
            onClick={() => setIsEraser(true)}
          >
            {t('eraseTool')}
          </button>
          <button
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors"
            onClick={() => setPaths(prev => prev.slice(0, -1))}
            disabled={paths.length === 0}
          >
            <Undo2 size={15} /> {t('undo')}
          </button>
          <button
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm bg-slate-700 text-slate-300 hover:bg-red-900 transition-colors"
            onClick={() => { setPaths([]); setCurrentPath(null); }}
            disabled={paths.length === 0}
          >
            <Trash2 size={15} />
          </button>
        </div>

        <button
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-green-700 hover:bg-green-600 text-white font-bold text-sm transition-colors active:scale-95"
          onClick={handleSave}
        >
          <Check size={16} /> {isAnnotation ? t('doneBtn') : t('save')}
        </button>
      </div>
    </div>
  );
}
