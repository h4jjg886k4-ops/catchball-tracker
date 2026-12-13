import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { drawCourtBase, generateArrows, drawBallLandings, drawDefenceDots, drawRally, ARROW_STYLE, TIP_STYLE, isTip } from '../../utils/heatmapDraw';
import { hitTestDrawings, boardPlayers } from '../../utils/drawingGeometry';
import { PLAYER_ERROR_TYPES } from '../../utils/courtAnnotations';

// Size a canvas to its box and paint it; repaint on resize
function usePaint(ref, paint, deps) {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const run = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
      paint(canvas.getContext('2d'), canvas.width, canvas.height);
    };
    run();
    window.addEventListener('resize', run);
    return () => window.removeEventListener('resize', run);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function HeatmapLegend({ t }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-slate-400 mt-2" data-heatmap-legend>
      <span className="flex items-center gap-1"><span className="inline-block w-5 h-1 rounded" style={{ background: ARROW_STYLE.repeated.color }} />{t('scoutLegendRepeated')}</span>
      <span className="flex items-center gap-1"><span className="inline-block w-5 h-0.5 rounded" style={{ background: ARROW_STYLE.single.color }} />{t('scoutLegendSingle')}</span>
      <span className="flex items-center gap-1"><span className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: TIP_STYLE.single.color }} />{t('legendTip')}</span>
      <span className="flex items-center gap-1"><span className="inline-block w-5 border-t-4 border-dashed" style={{ borderColor: TIP_STYLE.repeated.color }} />{t('legendTipRepeated')}</span>
      <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded-full bg-yellow-300 border border-slate-900" />🏐 {t('scoutLegendBall')}</span>
    </div>
  );
}

// Full-size view of one rally's board: the line, the 🏐 and where the players stood
function RallyView({ drawing, index, sets, roster, top, bottom, title, onClose, t }) {
  const ref = useRef(null);
  const players = boardPlayers(drawing, sets);
  const tagLabel = type => t(PLAYER_ERROR_TYPES.find(p => p.type === type)?.shortKey ?? 'errorsLabel');
  usePaint(ref, (ctx, w, h) => drawRally(ctx, drawing, { w, h, top, bottom, players, roster, tagLabel }), [drawing.id]);
  const named = id => roster.find(p => p.id === id);
  const attacker = named(drawing.attackerId);
  const involved = named(drawing.involvedPlayerId);
  return (
    <div className="safe-screen fixed inset-0 z-[60] flex flex-col bg-slate-900 animate-fade-in" data-rally-view>
      <div className="flex items-center justify-between px-4 py-3 bg-slate-800 border-b border-slate-700 flex-shrink-0">
        <div className="min-w-0">
          <div className="text-white font-bold text-sm truncate">{title} #{index + 1}</div>
          <div className="text-slate-400 text-xs">
            {drawing.score && <>{t('score')}: <bdi dir="ltr">{drawing.score.home}–{drawing.score.opponent}</bdi></>}
            {attacker && <> · <bdi dir="ltr">#{attacker.number}</bdi> {attacker.name}</>}
            {involved && <> · {t('scoutInvolvedShort')}: <bdi dir="ltr">#{involved.number}</bdi> {involved.name}</>}
          </div>
        </div>
        <button className="w-10 h-10 rounded-xl bg-slate-700 hover:bg-slate-600 flex items-center justify-center text-slate-200" onClick={onClose} aria-label={t('closeBtn')}>
          <X size={20} />
        </button>
      </div>
      <div className="flex-1 relative m-2 rounded-xl overflow-hidden border border-slate-700">
        <canvas ref={ref} className="absolute inset-0 w-full h-full" />
      </div>
      {players.length === 0 && <div className="text-slate-500 text-xs text-center pb-3">{t('rallyNoPlayers')}</div>}
    </div>
  );
}

// Heatmap of board drawings (normalized: my / the analyzed team at the bottom).
// Tap a line or a thumbnail to see that rally's full board; "Show defence
// positions" adds small dots for where the players stood.
export default function AttackHeatmap({
  drawings: allDrawings, sets, roster, top, bottom, t, title,
  fill = false, thumbnails = false, extraPaint = null, testId = 'heatmap',
}) {
  const ref = useRef(null);
  const [openIdx, setOpenIdx] = useState(null);
  const [showDefence, setShowDefence] = useState(false);
  const [typeFilter, setTypeFilter] = useState('all');   // 'all' | 'hit' | 'tip'
  const drawings = typeFilter === 'all' ? allDrawings
    : allDrawings.filter(d => (typeFilter === 'tip' ? isTip(d) : !isTip(d)));
  const tipCount = allDrawings.filter(isTip).length;
  const defence = drawings.flatMap(d => boardPlayers(d, sets));
  const key = drawings.map(d => d.id).join(',');
  usePaint(ref, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    drawCourtBase(ctx, w, h, top, bottom);
    if (showDefence) drawDefenceDots(ctx, defence, w, h);
    generateArrows(ctx, drawings, w, h);
    drawBallLandings(ctx, drawings, w, h);
    extraPaint?.(ctx, w, h);
  }, [key, top, bottom, showDefence, extraPaint]);

  const FILTERS = [['all', 'heatmapFilterAll', allDrawings.length], ['hit', 'heatmapFilterHits', allDrawings.length - tipCount], ['tip', 'heatmapFilterTips', tipCount]];

  function onTap(e) {
    const rect = ref.current.getBoundingClientRect();
    const pt = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    const i = hitTestDrawings(drawings, pt, rect.width, rect.height);
    if (i >= 0) setOpenIdx(i);
  }

  return (
    <div className={fill ? 'flex-1 min-h-0 flex flex-col' : ''} data-heatmap={testId}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-2">
      {/* All / Hits / Tips */}
      <div className="flex rounded-lg overflow-hidden border border-slate-600 text-xs font-semibold" role="group" data-type-filter>
        {FILTERS.map(([v, key, n]) => (
          <button
            key={v}
            type="button"
            aria-pressed={typeFilter === v}
            className={`min-h-[34px] px-3 ${typeFilter === v ? 'bg-blue-700 text-white' : 'bg-slate-800 text-slate-300'}`}
            onClick={() => { setTypeFilter(v); setOpenIdx(null); }}
          >
            {t(key)} <span className="opacity-70" dir="ltr">({n})</span>
          </button>
        ))}
      </div>
      {defence.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-slate-300 select-none">
          <input type="checkbox" className="w-4 h-4 accent-blue-500" checked={showDefence} onChange={e => setShowDefence(e.target.checked)} data-defence-toggle />
          {t('showDefencePositions')}
        </label>
      )}
      </div>
      <div className={fill ? 'flex-1 relative min-h-0 rounded-xl overflow-hidden border border-slate-700' : 'relative w-full max-w-sm mx-auto aspect-[3/4] rounded-lg overflow-hidden'}>
        <canvas ref={ref} className="absolute inset-0 w-full h-full cursor-pointer" onClick={onTap} />
      </div>
      <HeatmapLegend t={t} />
      <div className="text-slate-500 text-[10px] text-center mt-0.5">{t('tapLineForRally')}</div>
      {thumbnails && drawings.length > 0 && (
        <div className="flex gap-2 pt-2 overflow-x-auto flex-shrink-0" data-thumbs>
          {drawings.map((d, i) => (
            <button key={d.id} type="button" className="relative flex-shrink-0 text-center" onClick={() => setOpenIdx(i)}>
              <div className="text-slate-500 text-[10px] mb-0.5">#{i + 1}</div>
              {d.playerErrors?.length > 0 && (
                <span className="absolute top-3 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 border border-white text-white text-[10px] font-bold flex items-center justify-center">
                  {d.playerErrors.length}
                </span>
              )}
              {d.imageData ? (
                <img src={d.imageData} alt={`#${i + 1}`} className="w-16 h-24 object-cover rounded border border-slate-700" />
              ) : (
                <div className="w-16 h-24 rounded border border-slate-700 bg-slate-800 flex items-center justify-center text-slate-500 text-[10px]">#{i + 1}</div>
              )}
              <div className="text-slate-500 text-[10px] mt-0.5" dir="ltr">{d.score?.home}-{d.score?.opponent}</div>
            </button>
          ))}
        </div>
      )}
      {openIdx !== null && drawings[openIdx] && (
        <RallyView
          drawing={drawings[openIdx]} index={openIdx} sets={sets} roster={roster}
          top={top} bottom={bottom} title={title ?? t('attackHeatmap')}
          onClose={() => setOpenIdx(null)} t={t}
        />
      )}
    </div>
  );
}
