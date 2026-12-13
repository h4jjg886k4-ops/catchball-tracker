import { useCallback, useState } from 'react';
import { X, Download } from 'lucide-react';
import { useMatch } from '../../context/MatchContext';
import { useLanguage } from '../../context/LanguageContext';
import { normalizeDrawing } from '../../utils/courtOrientation';
import { sideLabelsFor } from '../../utils/teamLabels';
import { DEFENCE_ZONES } from '../../utils/courtAnnotations';
import { opponentAttackDrawings } from '../../utils/scouting';
import AttackHeatmap from '../heatmap/AttackHeatmap';

// Green dots where excellent defences were made (opponent on top): old +1 board
// tags at their saved spot, and new defence_excellent events at their zone's centre
function drawExcellentDefences(ctx, drawings, events, w, h) {
  const spots = [
    ...drawings.flatMap(raw => (normalizeDrawing(raw).playerPositive || []).map(p => p.position)),
    ...events.filter(e => e.type === 'defence_excellent' && e.zone)
      .map(e => DEFENCE_ZONES.find(z => z.id === e.zone)?.center),
  ].filter(Boolean);
  for (const pt of spots) {
    ctx.save();
    ctx.fillStyle = '#0ca30c';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(pt.x * w, pt.y * h, 7, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

export default function HeatmapModal() {
  const { state, dispatch } = useMatch();
  const { t } = useLanguage();
  const { showHeatmap, currentMatch } = state;
  const [activeTab, setActiveTab] = useState('attacks');

  const setIndex      = currentMatch ? currentMatch.currentSetIndex : 0;
  const currentSet    = currentMatch?.sets[setIndex];
  // Scouting: the analyzed team's own scoring attacks are not opponent attacks
  const attackDrawings  = opponentAttackDrawings(currentSet);
  const blockingDrawings = currentSet?.blockingDrawings || [];

  const activeDrawings = activeTab === 'attacks' ? attackDrawings : blockingDrawings;
  const taggedErrorCount = activeDrawings.reduce((n, d) => n + (d.playerErrors?.length || 0), 0);
  // excellent defences logged on the live screen with a zone (attack tab only)
  const zoneEvents = activeTab === 'attacks'
    ? (currentSet?.events || []).filter(e => e.type === 'defence_excellent' && e.zone)
    : [];
  const hasContent = activeDrawings.length > 0 || zoneEvents.length > 0;

  const sides = sideLabelsFor(currentMatch, t);
  const attackLabels   = { top: t('courtSideAttacks', { team: sides.opponent }), bottom: t('courtSideDefense', { team: sides.home }) };
  const blockingLabels = { top: t('courtBlockingMistakes'), bottom: t('courtSideCourt', { team: sides.home }) };
  const activeLabels   = activeTab === 'attacks' ? attackLabels : blockingLabels;

  const zoneKey = zoneEvents.map(e => e.id).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const paintExtras = useCallback((ctx, w, h) => drawExcellentDefences(ctx, activeDrawings, zoneEvents, w, h), [activeTab, zoneKey, activeDrawings.length]);

  function handleDownload() {
    const canvas = document.querySelector('[data-heatmap="live"] canvas');
    if (!canvas) return;
    const link = document.createElement('a');
    const suffix = activeTab === 'attacks' ? 'attacks' : 'blocking';
    link.download = `heatmap_${suffix}_set${setIndex + 1}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  if (!showHeatmap) return null;

  const noDataKey = activeTab === 'attacks' ? 'noAttackDrawings' : 'noBlockingDrawings';
  const countKey  = activeTab === 'attacks' ? 'attacksRecorded'  : 'blockingDrawingsCount';

  return (
    <div className="safe-screen fixed inset-0 z-50 flex flex-col bg-slate-900 animate-fade-in">

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-800 border-b border-slate-700 flex-shrink-0">
        <div>
          <div className="text-white font-bold">{t('attackHeatmap')} — {t('setLabel')} {setIndex + 1}</div>
          <div className="text-slate-400 text-xs mt-0.5">
            {t(countKey, { n: activeDrawings.length })}
            {taggedErrorCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded bg-red-900/60 border border-red-700 text-red-200 font-semibold">
                {t('playerErrorsTagged', { n: taggedErrorCount })}
              </span>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-800 hover:bg-blue-700 text-sm text-white transition-colors"
            onClick={handleDownload}
          >
            <Download size={14} /> {t('export')}
          </button>
          <button
            className="px-3 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-sm transition-colors"
            onClick={() => dispatch({ type: 'HIDE_HEATMAP' })}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 px-3 pt-3 pb-2 flex-shrink-0">
        <button
          className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
            activeTab === 'attacks'
              ? 'bg-red-900 border border-red-700 text-red-200'
              : 'bg-slate-700 border border-slate-600 text-slate-400 hover:text-slate-200'
          }`}
          onClick={() => setActiveTab('attacks')}
        >
          {t('opponentAttacksTab')}
          <span className="ml-1.5 text-xs opacity-70">({attackDrawings.length})</span>
        </button>
        <button
          className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
            activeTab === 'blocking'
              ? 'bg-amber-900 border border-amber-700 text-amber-200'
              : 'bg-slate-700 border border-slate-600 text-slate-400 hover:text-slate-200'
          }`}
          onClick={() => setActiveTab('blocking')}
        >
          {t('blockingMistakesTab')}
          <span className="ml-1.5 text-xs opacity-70">({blockingDrawings.length})</span>
        </button>
      </div>

      {!hasContent ? (
        <div className="flex-1 flex items-center justify-center text-slate-500 px-6 text-center">
          {t(noDataKey)}
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-0 flex flex-col mx-3 mb-2">
            <AttackHeatmap
              drawings={activeDrawings}
              sets={currentMatch?.sets ?? []}
              roster={currentMatch?.homeTeam.players ?? []}
              top={activeLabels.top}
              bottom={activeLabels.bottom}
              title={t('attackHeatmap')}
              extraPaint={paintExtras}
              fill thumbnails testId="live" t={t}
            />
          </div>
        </>
      )}

      <div className="flex gap-3 px-4 pb-4 pt-2 flex-shrink-0">
        <button
          className="flex-1 py-3 rounded-xl bg-blue-800 hover:bg-blue-700 text-white font-semibold transition-colors"
          onClick={() => {
            dispatch({ type: 'HIDE_HEATMAP' });
            dispatch({ type: 'START_NEW_SET' });
          }}
        >
          {t('startNextSet')}
        </button>
        <button
          className="flex-1 py-3 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-semibold transition-colors"
          onClick={() => dispatch({ type: 'END_MATCH' })}
        >
          {t('endMatch')}
        </button>
      </div>
    </div>
  );
}
