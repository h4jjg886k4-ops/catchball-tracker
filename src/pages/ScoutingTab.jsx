import { useEffect, useRef, useState } from 'react';
import { drawCourtBase, generateArrows, drawBallLandings } from '../utils/heatmapDraw';
import {
  scoutPlayerTable, playerDrawings, lostDrawings, lostBreakdown, zoneSplit, playerInsight,
  SCOUT_ZONES, SCOUT_LOST_METHODS,
} from '../utils/scouting';

const ZONE_KEY = { left: 'zoneLeft', center: 'zoneCenter', right: 'zoneRight', front: 'zoneFront', back: 'zoneBack' };
const DIR_KEY  = { left: 'scoutDirLeft', center: 'scoutDirCenter', right: 'scoutDirRight' };
// "#7 Dana" as one direction-isolated run, so it stays in order inside Hebrew text
const isolate = p => `\u2068#${p.number} ${p.name}\u2069`;

function Card({ title, sub, children, ...rest }) {
  return (
    <div className="bg-slate-800 rounded-xl border border-slate-700 p-3" {...rest}>
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <h3 className="text-white font-bold text-sm">{title}</h3>
        {sub && <span className="text-slate-400 text-xs">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

// Court with arrows (repeated directions drawn thicker, with a count) and 🏐 landing
// spots. Drawings are normalized: analyzed team at the bottom, opponent on top.
function ScoutCourt({ drawings, topLabel, bottomLabel, testId }) {
  const ref = useRef(null);
  const key = drawings.map(d => d.id).join(',');
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const paint = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawCourtBase(ctx, canvas.width, canvas.height, topLabel, bottomLabel);
      generateArrows(ctx, drawings, canvas.width, canvas.height);
      drawBallLandings(ctx, drawings, canvas.width, canvas.height);
    };
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, topLabel, bottomLabel]);
  return (
    <div className="relative w-full max-w-sm mx-auto aspect-[3/4] rounded-lg overflow-hidden" data-scout-court={testId}>
      <canvas ref={ref} className="absolute inset-0 w-full h-full" />
    </div>
  );
}

function Legend({ t }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-slate-400 mt-2">
      <span className="flex items-center gap-1"><span className="inline-block w-5 h-1 rounded bg-red-500" />{t('scoutLegendRepeated')}</span>
      <span className="flex items-center gap-1"><span className="inline-block w-5 h-0.5 rounded bg-orange-500" />{t('scoutLegendSingle')}</span>
      <span>🏐 {t('scoutLegendBall')}</span>
    </div>
  );
}

// Left / Center / Right and Front / Back as "%" with the count beside each number
function ZoneSplit({ split, t }) {
  if (!split.total) return null;
  const tile = z => (
    <div key={z} className="rounded-lg bg-slate-900/60 border border-slate-700 px-2 py-1.5 text-center" data-zone={z}>
      <div className="text-slate-400 text-[11px]">{t(ZONE_KEY[z])}</div>
      <div className="text-white font-bold tabular-nums">
        {split.zones[z].pct}% <span className="text-slate-500 text-xs font-normal" dir="ltr">({split.zones[z].n})</span>
      </div>
    </div>
  );
  return (
    <div className="mt-3">
      <div className="grid grid-cols-3 gap-1.5">{SCOUT_ZONES.slice(0, 3).map(tile)}</div>
      <div className="grid grid-cols-2 gap-1.5 mt-1.5">{SCOUT_ZONES.slice(3).map(tile)}</div>
      <div className="text-slate-500 text-[11px] mt-1.5">
        {t('scoutZoneBasis', { n: split.total })} · {t('scoutZonesNote')}
      </div>
      {split.small && (
        <div className="text-amber-400 text-[11px] mt-0.5" data-small-sample>⚠ {t('scoutSmallSample', { n: split.total })}</div>
      )}
    </div>
  );
}

export default function ScoutingTab({ match, sets, t, sideLabels }) {
  const players = match.homeTeam.players;
  const { teamPoints, rows } = scoutPlayerTable(sets, players);
  const withDirections = players.filter(p => playerDrawings(sets, p.id).length > 0);
  const [pickedId, setPickedId] = useState(null);
  const picked = players.find(p => p.id === pickedId) ?? rows.find(r => withDirections.includes(r.player))?.player ?? withDirections[0] ?? null;
  const pickedDrawings = picked ? playerDrawings(sets, picked.id) : [];
  const lost = lostDrawings(sets);
  const breakdown = lostBreakdown(sets);
  const insights = rows
    .map(r => ({ player: r.player, ins: playerInsight(sets, r.player.id) }))
    .filter(x => x.ins);
  const top = sideLabels.opponent.toLocaleUpperCase();
  const bottom = sideLabels.home.toLocaleUpperCase();

  return (
    <div className="space-y-3" data-scouting-tab>
      {/* Points by player */}
      <Card title={t('scoutPointsTable')} sub={t('scoutTeamPoints', { n: teamPoints })} data-scout-table>
        {rows.length === 0 ? (
          <div className="text-slate-500 text-sm">{t('scoutNoPoints')}</div>
        ) : (
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-400 text-xs border-b border-slate-700">
                  <th className="text-start font-semibold px-1 py-1.5">#</th>
                  <th className="text-start font-semibold px-1">{t('players')}</th>
                  <th className="font-semibold px-1">{t('scoutColPts')}</th>
                  <th className="font-semibold px-1">{t('scoutColAtt')}</th>
                  <th className="font-semibold px-1">{t('scoutColAce')}</th>
                  <th className="font-semibold px-1">{t('scoutColBlk')}</th>
                  <th className="font-semibold px-1">{t('scoutColLogged')}</th>
                  <th className="font-semibold px-1">{t('scoutColShare')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.player.id} className="border-b border-slate-700/50 text-center tabular-nums">
                    <td className="text-start px-1 py-1.5 text-slate-400" dir="ltr">{r.player.number}</td>
                    <td className="text-start px-1 text-white font-semibold">{r.player.name}</td>
                    <td className="px-1 text-green-300 font-bold">{r.points}</td>
                    <td className="px-1 text-slate-300">{r.attack}</td>
                    <td className="px-1 text-slate-300">{r.ace}</td>
                    <td className="px-1 text-slate-300">{r.block}</td>
                    <td className="px-1 text-slate-300">{r.attacksLogged}</td>
                    <td className="px-1 text-slate-300">{r.share !== null ? `${r.share}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Insights */}
      {insights.length > 0 && (
        <Card title={t('scoutInsightsTitle')} data-scout-insights>
          <ul className="space-y-1">
            {insights.map(({ player, ins }) => (
              <li key={player.id} className="text-sm text-slate-200">
                • {ins.tied.length > 1
                  ? t('scoutInsightTie', { who: isolate(player), dirs: ins.tied.map(z => t(DIR_KEY[z])).join(t('scoutAnd')), n: ins.n, total: ins.total })
                  : t('scoutInsight', { who: isolate(player), pct: ins.pct, dir: t(DIR_KEY[ins.zone]), n: ins.n, total: ins.total })}
                {ins.small && <span className="text-amber-400 text-xs"> · ⚠ {t('scoutSmallSample', { n: ins.total })}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Attack directions by player */}
      <Card title={t('scoutPlayerHeatmap')} data-scout-player-heatmap>
        {withDirections.length === 0 ? (
          <div className="text-slate-500 text-sm">{t('scoutNoDirections')}</div>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {withDirections.map(p => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={picked?.id === p.id}
                  className={`min-h-[40px] px-3 rounded-lg border text-sm font-semibold ${picked?.id === p.id ? 'bg-blue-600 border-blue-300 text-white' : 'bg-slate-700 border-slate-600 text-slate-200'}`}
                  onClick={() => setPickedId(p.id)}
                >
                  <bdi dir="ltr">#{p.number}</bdi> {p.name}
                </button>
              ))}
            </div>
            <ScoutCourt drawings={pickedDrawings} topLabel={top} bottomLabel={bottom} testId="player" />
            <Legend t={t} />
            <ZoneSplit split={zoneSplit(pickedDrawings)} t={t} />
          </>
        )}
      </Card>

      {/* How they lose points */}
      <Card title={t('scoutLostTitle')} sub={t('scoutLostTotal', { n: breakdown.total })} data-scout-lost>
        {breakdown.total === 0 ? (
          <div className="text-slate-500 text-sm">{t('scoutNoLost')}</div>
        ) : (
          <>
            <div className="space-y-1 mb-3">
              {[...SCOUT_LOST_METHODS, { method: 'untagged', labelKey: 'scoutUntagged' }].map(m => {
                const n = breakdown.by[m.method];
                const pct = Math.round(n / breakdown.total * 100);
                return (
                  <div key={m.method} className="flex items-center gap-2 text-sm" data-lost-method={m.method}>
                    <span className="w-28 flex-shrink-0 text-slate-300">{t(m.labelKey)}</span>
                    <div className="flex-1 h-2.5 rounded bg-slate-900/70 overflow-hidden">
                      <div className={`h-full rounded ${m.method === 'untagged' ? 'bg-slate-500' : 'bg-red-500'}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-16 text-end tabular-nums text-slate-300">{pct}% <span className="text-slate-500 text-xs" dir="ltr">({n})</span></span>
                  </div>
                );
              })}
            </div>
            {lost.length > 0 && (
              <>
                <ScoutCourt drawings={lost} topLabel={top} bottomLabel={bottom} testId="lost" />
                <Legend t={t} />
                <ZoneSplit split={zoneSplit(lost)} t={t} />
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
