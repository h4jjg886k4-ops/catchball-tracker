import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { useOptionalMatch } from '../context/MatchContext';
import {
  Brain, TrendingUp, AlertTriangle, Award, ChevronDown, ChevronUp,
  RefreshCw, Loader2, Zap, Sparkles, Shield, MapPin,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  LineChart, Line, ReferenceLine, ReferenceArea, Cell, ResponsiveContainer, LabelList,
} from 'recharts';
import {
  calcAdvancedPlayerStats, calcAdvancedTeamStats,
  calcMomentum, calcClutchStats, calcErrorByGameState,
  fetchAIInsights,

  calcFrontRowCombos, calcBlockingZoneStats,
  rankByContribution, pickBestPlayer, formatEff, SMALL_SAMPLE_ATTEMPTS, calcOpponentErrors, calcTeamClutch,
} from '../utils/analysisStats';
import { EVENT_TYPE_I18N_KEY } from '../i18n/translations';
import { HOME_SCORE_EVENTS, OPPONENT_SCORE_EVENTS, OPPONENT_ERROR_REASONS, PLAYER_ERROR_EVENTS, STATS_VERSION } from '../utils/constants';
import { findDrawingForEvent, playerErrorLabelKey, describePositiveTag, boardErrorTags, describeExcellentDefence } from '../utils/courtAnnotations';
import { calcServeOutcomes } from '../utils/stats';
import { setRallies, findRuns, findPhases, runSummary } from '../utils/momentum';
import { describeManualScore, sideLabelsFor } from '../utils/teamLabels';
import { opponentAttackDrawings } from '../utils/scouting';
import AttackHeatmap from '../components/heatmap/AttackHeatmap';
import { scoutEventLabelKey } from '../utils/scouting';
import EffValue from '../components/ui/EffValue';

const ERROR_RED_RAMP = ['#7f1d1d', '#991b1b', '#b91c1c', '#dc2626', '#ef4444', '#f87171'];

// Error chart rows = the app-wide error definition; * marks errors that don't give the opponent a point
const ERROR_TYPE_DEFS = [...PLAYER_ERROR_EVENTS].map(type => ({
  type,
  labelKey: EVENT_TYPE_I18N_KEY[type],
  directPts: OPPONENT_SCORE_EVENTS.has(type),
}));

const TOOLTIP_STYLE = {
  background: '#1e293b',
  border: '1px solid #334155',
  color: '#f1f5f9',
  fontSize: 12,
  borderRadius: 8,
};

function pctStr(pct, num, den) {
  if (pct === null || !den) return '—';
  return `${pct}% (${num}/${den})`;
}

function scoreStr(s) {
  return s ? `${s.home}–${s.opp}` : '—';
}

function Card({ children, className = '' }) {
  return (
    <div className={`bg-slate-800 rounded-xl border border-slate-700 overflow-hidden ${className}`}>
      {children}
    </div>
  );
}

function SectionHeader({ title, icon: Icon, action }) {
  return (
    <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
      <div className="flex items-center gap-2">
        {Icon && <Icon size={14} className="text-blue-400" />}
        <span className="text-slate-200 font-semibold text-sm">{title}</span>
      </div>
      {action}
    </div>
  );
}

// Opponent attacks drawn on the boards (+1, ⛔, older attack boards) for the selected sets
function AttackHeatmapSection({ currentMatch, sets, t }) {
  const drawings = sets.flatMap(opponentAttackDrawings);
  if (!drawings.length) return null;
  const sides = sideLabelsFor(currentMatch, t);
  return (
    <Card>
      <SectionHeader title={`${t('attackHeatmap')} (${drawings.length})`} icon={MapPin} />
      <div className="p-3">
        <AttackHeatmap
          drawings={drawings} sets={sets} roster={currentMatch.homeTeam.players}
          top={t('courtSideAttacks', { team: sides.opponent })} bottom={t('courtSideDefense', { team: sides.home })}
          title={t('attackHeatmap')} thumbnails testId="analysis" t={t}
        />
      </div>
    </Card>
  );
}

function MiniStat({ label, value, color = 'text-white', sub }) {
  return (
    <div className="text-center px-2 py-3">
      <div className={`font-black tabular-nums text-xl ${color}`}>{value ?? '—'}</div>
      <div className="text-slate-500 text-[10px] mt-0.5 leading-tight">{label}</div>
      {sub && <div className="text-slate-600 text-[10px]">{sub}</div>}
    </div>
  );
}

// ── Match Score Banner ────────────────────────────────────────────────────────
function MatchScoreHeader({ currentMatch, t }) {
  const setsWon  = currentMatch.sets.filter(s => s.winner === 'home').length;
  const setsLost = currentMatch.sets.filter(s => s.winner === 'opponent').length;
  const completedSets = currentMatch.sets.filter(s => s.winner);

  return (
    <Card>
      <div className="px-4 py-4 text-center">
        <div className="flex items-center justify-center gap-5">
          <div className="text-right flex-1">
            <div className="text-green-300 font-bold text-[10px] uppercase tracking-wide truncate">{currentMatch.homeTeam.name}</div>
            <div className="text-green-400 font-black text-5xl tabular-nums">{setsWon}</div>
          </div>
          <div className="text-slate-600 text-xl font-light pb-1">–</div>
          <div className="text-left flex-1">
            <div className="text-red-300 font-bold text-[10px] uppercase tracking-wide truncate">{currentMatch.opponentTeam.name}</div>
            <div className="text-red-400 font-black text-5xl tabular-nums">{setsLost}</div>
          </div>
        </div>
        {completedSets.length > 0 && (
          <div className="mt-3 flex justify-center gap-2 flex-wrap">
            {completedSets.map((set, i) => (
              <div key={i} className={`text-xs px-2.5 py-1 rounded-full border ${
                set.winner === 'home'
                  ? 'bg-green-900/30 border-green-700/50 text-green-300'
                  : 'bg-red-900/30 border-red-700/50 text-red-300'
              }`}>
                {t('setLabel')} {i + 1}: {set.homeScore}–{set.opponentScore}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

// ── Summary Cards ─────────────────────────────────────────────────────────────
function SummaryCards({ teamStats, bestPlayer, momentum, serveOutcomes, t }) {
  const fmtScore = s => (s > 0 ? `+${s}` : String(s));

  const fmt = (pct, num, den) =>
    pct !== null && den ? `${pct}% (${num}/${den})` : '—';

  const cards = [
    {
      label: t('sideOutPctLabel'),
      value: fmt(serveOutcomes.sideOut.pct, serveOutcomes.sideOut.won, serveOutcomes.sideOut.total),
      sub: t('sideOutPctHint'),
      color: 'text-emerald-400',
    },
    {
      label: t('holdPctLabel'),
      value: fmt(serveOutcomes.hold.pct, serveOutcomes.hold.won, serveOutcomes.hold.total),
      sub: t('holdPctHint'),
      color: 'text-sky-400',
    },
    {
      label: t('teamAttackPctLabel'),
      value: <EffValue eff={teamStats.teamAttackEff} attempts={teamStats.totalAttackAttempts} />,
      color: 'text-cyan-400',
    },
    {
      label: t('team2ndBallPct'),
      value: <EffValue eff={teamStats.team2ndEff} attempts={teamStats.total2ndAttempts} />,
      color: 'text-green-400',
    },
    {
      label: t('team3rdBallPct'),
      value: <EffValue eff={teamStats.team3rdEff} attempts={teamStats.total3rdAttempts} />,
      color: 'text-purple-400',
    },
    {
      label: t('longestRun'),
      value: momentum ? String(momentum.maxHomeRun.count) : '—',
      sub: t('consecutive'),
      color: 'text-yellow-400',
    },
    {
      label: t('mvp'),
      value: bestPlayer ? bestPlayer.player.name : '—',
      sub: bestPlayer ? `${t('contributionScore')} ${fmtScore(bestPlayer.score)}` : '',
      color: 'text-yellow-400',
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-2">
      {cards.map((c, i) => (
        <Card key={i}>
          <div className="p-3 text-center">
            <div className={`font-bold text-sm leading-tight ${c.color}`}>{c.value}</div>
            <div className="text-slate-400 text-[10px] mt-0.5 leading-tight">{c.label}</div>
            {c.sub && <div className="text-slate-500 text-[10px]">{c.sub}</div>}
          </div>
        </Card>
      ))}
    </div>
  );
}

// ── AI Insights ───────────────────────────────────────────────────────────────
function AIInsightsSection({ insights, loading, error, noKey, generatedAt, outdated, onGenerate, t }) {
  const timeLabel = generatedAt
    ? new Date(generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    : null;

  return (
    <Card>
      <SectionHeader
        title={t('aiInsights')}
        icon={Brain}
        action={
          onGenerate && !noKey && insights && !loading && (
            <button
              onClick={onGenerate}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs text-slate-300 transition-colors"
            >
              <RefreshCw size={11} />
              {t('regenerateInsights')}
            </button>
          )
        }
      />

      {timeLabel && (
        <div className="px-4 pt-2 pb-0 text-slate-500 text-[10px]">
          {t('insightsGeneratedAt')} {timeLabel}
        </div>
      )}

      <div className="p-4 space-y-2">
        {outdated && insights && !loading && (
          <div className="flex items-center justify-between gap-3 bg-amber-950/40 border border-amber-700/60 rounded-xl px-3 py-2.5">
            <p className="text-amber-300 text-xs leading-snug">{t('insightsOutdated')}</p>
            {onGenerate && (
              <button
                onClick={onGenerate}
                className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-600 text-white text-xs font-semibold transition-colors"
              >
                <RefreshCw size={11} /> {t('regenerateInsights')}
              </button>
            )}
          </div>
        )}
        {noKey && (
          <div className="text-slate-500 text-sm text-center py-3">{t('aiNoKey')}</div>
        )}
        {loading && (
          <div className="flex items-center justify-center gap-2 py-4 text-blue-400 text-sm">
            <Loader2 size={16} className="animate-spin" />
            {t('generatingInsights')}
          </div>
        )}
        {error && !loading && (
          <div className="bg-red-950/50 border border-red-700/60 rounded-xl p-4 space-y-2">
            <div className="text-red-400 text-sm font-semibold">{t('aiInsightsError')}</div>
            <pre className="text-red-300 text-[11px] font-mono whitespace-pre-wrap break-all leading-relaxed">{error}</pre>
          </div>
        )}
        {!insights && !loading && !error && !noKey && (
          <div className="flex flex-col items-center gap-3 py-5">
            <p className="text-slate-500 text-sm">{t('noInsightsYet')}</p>
            {onGenerate && <button
              onClick={onGenerate}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 active:scale-95 text-white font-semibold text-sm transition-all"
            >
              <Sparkles size={14} />
              {t('generateInsights')}
            </button>}
          </div>
        )}
        {insights && insights.map((insight, i) => (
          <div
            key={i}
            className="flex items-start gap-3 bg-slate-700/40 rounded-xl px-4 py-3 border border-slate-600/50"
          >
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-blue-600 flex items-center justify-center text-[10px] font-black text-white mt-0.5">
              {i + 1}
            </span>
            <p className="text-slate-200 text-sm leading-relaxed">{insight}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Player Attack Efficiency Chart ────────────────────────────────────────────
function AttackEfficiencyChart({ playerAdvancedList, t }) {
  const data = playerAdvancedList
    .filter(({ stats }) => stats.totalAttackAttempts > 0)
    .sort((a, b) => b.stats.attackEff - a.stats.attackEff)
    .map(({ player, stats }) => ({
      // ※ marks a small sample (under 10 attempts)
      name: stats.totalAttackAttempts < SMALL_SAMPLE_ATTEMPTS ? `${player.name} ※` : player.name,
      eff: Math.round(stats.attackEff * 1000) / 1000,
      attempts: stats.totalAttackAttempts,
    }));

  if (!data.length) return null;
  const h = Math.max(data.length * 44 + 30, 120);

  return (
    <Card>
      <SectionHeader title={t('attackEfficiency')} icon={TrendingUp} />
      <div className="p-3">
        <ResponsiveContainer width="100%" height={h}>
          <BarChart layout="vertical" data={data} margin={{ left: 8, right: 48, top: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" horizontal={false} />
            <XAxis type="number" domain={[dataMin => Math.min(0, Math.floor(dataMin * 10) / 10), dataMax => Math.max(0.5, Math.ceil(dataMax * 10) / 10)]} tick={{ fill: '#94a3b8', fontSize: 11 }} tickFormatter={v => v.toFixed(1)} />
            <YAxis type="category" dataKey="name" tick={{ fill: '#e2e8f0', fontSize: 12 }} width={90} />
            <ReferenceLine x={0} stroke="#64748b" />
            <Tooltip
              formatter={(v, _, props) => [`${formatEff(v)} (${t('attemptsFmt', { n: props.payload.attempts })})`, t('overallAttPct')]}
              contentStyle={TOOLTIP_STYLE}
            />
            <Bar dataKey="eff" fill="#3b82f6" radius={4}>
              <LabelList dataKey="eff" position="right" formatter={v => formatEff(v)} style={{ fill: '#94a3b8', fontSize: 11 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

// ── Player Contribution Table ─────────────────────────────────────────────────
function PlayerContributionTable({ ranked, bestPlayer, t }) {
  const sorted = ranked;

  return (
    <Card>
      <SectionHeader title={t('playerContribution')} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-700">
              <th className="text-left px-3 py-2 text-slate-400 font-semibold text-xs">{t('player')}</th>
              <th className="text-center px-2 py-2 text-yellow-400 font-semibold text-xs">{t('contributionScore')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('totalPtsLabel')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('secondBallPct')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('thirdBallPct')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('totalErrLabel')}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ player, stats, score }) => (
              <tr key={player.id} className={`border-b border-slate-700/50 ${bestPlayer?.player.id === player.id ? 'bg-yellow-900/10' : ''}`}>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    {bestPlayer?.player.id === player.id && <Award size={12} className="text-yellow-400 flex-shrink-0" />}
                    <div>
                      <div className="text-white text-xs font-medium">{player.name}</div>
                      <div className="text-slate-500 text-[10px]">#{player.number}</div>
                    </div>
                  </div>
                </td>
                <td className="text-center px-2 py-2">
                  <span className={`font-bold text-sm tabular-nums ${
                    score > 0 ? 'text-yellow-400' : score < 0 ? 'text-red-400' : 'text-slate-500'
                  }`}>{score > 0 ? `+${score}` : score}</span>
                </td>
                <td className="text-center px-2 py-2 text-green-400 font-bold">{stats.totalPoints}</td>
                <td className="text-center px-2 py-2 text-slate-300 text-xs"><EffValue eff={stats.attackEff2nd} attempts={stats.attempts2nd} /></td>
                <td className="text-center px-2 py-2 text-slate-300 text-xs"><EffValue eff={stats.attackEff3rd} attempts={stats.attempts3rd} /></td>
                <td className="text-center px-2 py-2 text-red-400">{stats.totalMistakes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ── Attack Distribution Chart ─────────────────────────────────────────────────
function AttackDistributionChart({ playerAdvancedList, t }) {
  const data = playerAdvancedList
    .filter(({ stats }) => stats.totalAttackWins > 0)
    .sort((a, b) => b.stats.totalAttackWins - a.stats.totalAttackWins)
    .map(({ player, stats }) => ({
      name: player.name,
      [t('secondBallLabel')]: stats.wins2nd,
      [t('thirdBallLabel')]: stats.wins3rd,
    }));

  if (!data.length) return null;
  const h = Math.max(data.length * 44 + 60, 140);

  return (
    <Card>
      <SectionHeader title={t('attackDistribution')} />
      <div className="p-3">
        <ResponsiveContainer width="100%" height={h}>
          <BarChart layout="vertical" data={data} margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
            <YAxis type="category" dataKey="name" tick={{ fill: '#e2e8f0', fontSize: 12 }} width={72} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
            <Bar dataKey={t('secondBallLabel')} stackId="a" fill="#3b82f6" radius={[0, 0, 0, 0]} />
            <Bar dataKey={t('thirdBallLabel')} stackId="a" fill="#10b981" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

// ── Score Timeline ────────────────────────────────────────────────────────────
// Lines = running score; shaded bands = runs of 3+ (green ours, red theirs); dot = set end.
// Tapping anywhere shows the rally, and — inside a band — the run and who was on court.
const TIMELINE_Y_AXIS_W = 32;
const TIMELINE_MARGIN = { left: 0, right: 16, top: 16, bottom: 8 };

function ScoreTimelineChart({ sets, setIndexOffset = 0, homeTeamName, opponentName, players, t }) {
  const [picked, setPicked] = useState(null);   // { setNum, n } — tapped rally
  const playerName = useMemo(() => Object.fromEntries(players.map(p => [p.id, `#${p.number} ${p.name}`])), [players]);
  const perSet = useMemo(() => sets.map((set, idx) => {
    const rallies = setRallies(set);
    return { setNum: setIndexOffset + idx + 1, rallies, runs: findRuns(rallies) };
  }).filter(s => s.rallies.length > 0), [sets, setIndexOffset]);
  if (!perSet.length) return null;

  const teamName = team => (team === 'home' ? homeTeamName : opponentName);
  // each name isolated so Hebrew / English names keep their own reading order
  const lineupText = ids => (ids
    ? ids.map((id, i) => <span key={id}>{i > 0 && ', '}<bdi>{playerName[id] ?? '?'}</bdi></span>)
    : t('noLineupData'));

  return (
    <Card>
      <SectionHeader title={t('scoreTimeline')} />
      {perSet.map(({ setNum, rallies, runs }, idx) => {
        const data = rallies.map(r => ({ rally: r.n, home: r.after.home, opponent: r.after.opp }));
        const maxScore = Math.max(...data.map(d => Math.max(d.home, d.opponent)));
        const last = data.length - 1;
        const setEndDot = color => function SetEndDot({ cx, cy, index }) {
          return index === last
            ? <circle cx={cx} cy={cy} r={5} fill={color} stroke="#0f172a" strokeWidth={2} />
            : <g />;
        };
        // Rally details: who scored, and — inside a run — the run, its score range and the lineup
        const details = n => {
          const r = rallies[n - 1];
          if (!r) return null;
          const run = runs.find(x => n >= x.start && n <= x.end);
          return (
            <>
              <div className="font-semibold">{t('rallyLabel')} {r.n} · <bdi dir="ltr">{r.after.home}–{r.after.opp}</bdi></div>
              <div className={r.winner === 'home' ? 'text-green-300' : 'text-red-300'}>{t('pointTo', { team: teamName(r.winner) })}</div>
              {run && (
                <>
                  <div className="pt-1 font-semibold"><bdi>{t('runOf', { team: teamName(run.team), n: run.length })}</bdi></div>
                  <div><bdi dir="ltr">{run.from.home}-{run.from.opp} → {run.to.home}-{run.to.opp}</bdi></div>
                </>
              )}
              <div className="text-slate-400 text-[11px]">{t('onCourt')}: {lineupText((run ?? r).lineup)}</div>
            </>
          );
        };
        // Tap → rally number from the x position (plot area = width minus y-axis and margins)
        const onTap = e => {
          const rect = e.currentTarget.getBoundingClientRect();
          const plotLeft = TIMELINE_Y_AXIS_W + TIMELINE_MARGIN.left;
          const plotW = rect.width - plotLeft - TIMELINE_MARGIN.right;
          const frac = Math.min(1, Math.max(0, (e.clientX - rect.left - plotLeft) / plotW));
          const n = Math.round(1 + frac * (Math.max(2, data.length) - 1));
          setPicked(p => (p?.setNum === setNum && p.n === n ? null : { setNum, n }));
        };
        const pickedN = picked?.setNum === setNum ? picked.n : null;
        return (
          <div key={setNum}>
            {perSet.length > 1 && (
              <div className="px-4 pt-3 pb-0 text-slate-400 text-xs font-bold uppercase tracking-wider">
                {t('setLabel')} {setNum}
              </div>
            )}
            <div className="px-3 pt-2 relative" dir="ltr">
              <ResponsiveContainer width="100%" height={190}>
                <LineChart data={data} margin={TIMELINE_MARGIN}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="rally" type="number" domain={[1, Math.max(2, data.length)]} allowDecimals={false}
                    tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} allowDecimals={false} domain={[0, maxScore + 2]} width={TIMELINE_Y_AXIS_W} />
                  {runs.map((run, i) => (
                    <ReferenceArea key={i} x1={run.start - 0.5} x2={run.end + 0.5} ifOverflow="hidden"
                      fill={run.team === 'home' ? '#22c55e' : '#ef4444'} fillOpacity={0.16} stroke="none" />
                  ))}
                  {pickedN && <ReferenceLine x={pickedN} stroke="#e2e8f0" strokeDasharray="4 3" />}
                  <Line type="monotone" dataKey="home" stroke="#3b82f6" strokeWidth={2} name={homeTeamName}
                    dot={setEndDot('#3b82f6')} activeDot={{ r: 4 }} isAnimationActive={false} />
                  <Line type="monotone" dataKey="opponent" stroke="#ef4444" strokeWidth={2} name={opponentName}
                    dot={setEndDot('#ef4444')} activeDot={{ r: 4 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
              {/* transparent tap layer over the chart: tap (or click) a rally for its details below */}
              <div
                className="absolute inset-0 mx-3 mt-2 cursor-pointer"
                data-timeline-tap={setNum}
                onClick={onTap}
                role="button"
                aria-label={t('timelineTapHint')}
              />
            </div>
            {pickedN && (
              <div className="mx-4 mt-1 rounded-lg bg-slate-900/70 border border-slate-700 px-3 py-2 text-xs text-slate-200 space-y-0.5" data-timeline-details>
                {details(pickedN)}
              </div>
            )}
            {idx < perSet.length - 1 && <div className="border-t border-slate-700/50 mx-4 mt-2" />}
          </div>
        );
      })}
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 border-t border-slate-700/50 text-[11px] text-slate-300">
        <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 rounded bg-blue-500" />{homeTeamName}</span>
        <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 rounded bg-red-500" />{opponentName}</span>
        <span className="flex items-center gap-1.5"><span className="w-4 h-3 rounded-sm bg-green-500/30 border border-green-600/50" />{t('legendOurRun')}</span>
        <span className="flex items-center gap-1.5"><span className="w-4 h-3 rounded-sm bg-red-500/30 border border-red-600/50" />{t('legendTheirRun')}</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-slate-300" />{t('legendSetEnd')}</span>
        <span className="text-slate-500">{t('timelineTapHint')}</span>
      </div>
    </Card>
  );
}

// ── Momentum Cards ────────────────────────────────────────────────────────────
function MomentumSection({ momentum, homeTeamName, t }) {
  if (!momentum) return null;
  const { maxHomeRun, maxOppRun, maxLead, maxLeadScore } = momentum;

  const cards = [
    maxHomeRun.count > 0 && {
      icon: '🔥',
      text: t('teamScoredRun', {
        count: maxHomeRun.count,
        start: scoreStr(maxHomeRun.startScore),
        end: scoreStr(maxHomeRun.endScore),
      }),
      color: 'border-blue-600/40 bg-blue-900/20',
    },
    maxOppRun.count > 0 && {
      icon: '⚠️',
      text: t('oppScoredRun', {
        count: maxOppRun.count,
        start: scoreStr(maxOppRun.startScore),
        end: scoreStr(maxOppRun.endScore),
      }),
      color: 'border-red-600/40 bg-red-900/20',
    },
    maxLead > 0 && {
      icon: '📈',
      text: t('largestLead', {
        lead: maxLead,
        score: scoreStr(maxLeadScore),
      }),
      color: 'border-green-600/40 bg-green-900/20',
    },
  ].filter(Boolean);

  return (
    <Card>
      <SectionHeader title={t('momentumLabel')} icon={Zap} />
      <div className="p-4 space-y-2">
        {cards.map((c, i) => (
          <div key={i} className={`flex items-start gap-3 rounded-xl px-4 py-3 border ${c.color}`}>
            <span className="text-lg">{c.icon}</span>
            <p className="text-slate-200 text-sm leading-relaxed">{c.text}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Clutch Analysis ───────────────────────────────────────────────────────────
function ClutchSection({ playerAdvancedList, clutchMap, teamClutch, t }) {
  const hasClutch = playerAdvancedList.some(({ player }) => {
    const c = clutchMap[player.id];
    return c && c.clutchTotal > 0;
  });

  const sorted = [...playerAdvancedList]
    .map(({ player, stats }) => ({ player, stats, clutch: clutchMap[player.id] }))
    .filter(({ clutch }) => clutch && clutch.clutchTotal > 0)
    .sort((a, b) => b.clutch.clutchPoints - a.clutch.clutchPoints);

  const topClutch = sorted[0];

  return (
    <Card>
      <SectionHeader title={t('clutchPerformance')} />
      {teamClutch.total > 0 && (
        <div className="px-4 py-2 border-b border-slate-700/60 text-xs text-slate-300">
          {t('teamClutchLine', { won: teamClutch.won, lost: teamClutch.lost })}
        </div>
      )}
      {!hasClutch ? (
        <div className="p-4 text-slate-500 text-sm text-center">{t('noClutch')}</div>
      ) : (
        <>
          {topClutch && (
            <div className="px-4 py-3 bg-yellow-900/10 border-b border-yellow-800/30">
              <p className="text-yellow-300 text-sm">
                {t('clutchInsightTpl', {
                  name: topClutch.player.name,
                  x: topClutch.clutch.clutchPoints,
                  total: topClutch.stats.totalPoints,
                })}
              </p>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-left px-3 py-2 text-slate-400 font-semibold text-xs">{t('player')}</th>
                  <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('clutchPts')}</th>
                  <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('clutchErr')}</th>
                  <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('clutchPct')}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map(({ player, clutch }) => (
                  <tr key={player.id} className="border-b border-slate-700/50">
                    <td className="px-3 py-2 text-white text-xs">
                      {player.name} <span className="text-slate-500">#{player.number}</span>
                    </td>
                    <td className="text-center px-2 py-2 text-green-400 font-bold">{clutch.clutchPoints}</td>
                    <td className="text-center px-2 py-2 text-red-400">{clutch.clutchErrors}</td>
                    <td className="text-center px-2 py-2">
                      <span className={`text-xs font-semibold ${
                        clutch.clutchPct === null ? 'text-slate-500' :
                        clutch.clutchPct >= 60 ? 'text-green-400' :
                        clutch.clutchPct >= 40 ? 'text-yellow-400' : 'text-red-400'
                      }`}>
                        {clutch.clutchPct !== null ? `${clutch.clutchPct}%` : '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

// ── Error Analysis Table + Chart ──────────────────────────────────────────────
function ErrorAnalysisSection({ playerAdvancedList, errorStateMap, t }) {
  const data = playerAdvancedList
    .map(({ player }) => ({ player, e: errorStateMap[player.id] }))
    .filter(({ e }) => e && e.total > 0)
    .sort((a, b) => b.e.total - a.e.total);

  const chartData = data.map(({ player, e }) => ({
    name: player.name,
    [t('whileLeading')]: e.leading,
    [t('whileTied')]:    e.tied,
    [t('whileTrailing')]: e.trailing,
  }));

  if (!data.length) return null;
  const h = Math.max(data.length * 44 + 60, 140);

  return (
    <Card>
      <SectionHeader title={t('errorAnalysis')} icon={AlertTriangle} />
      {/* Table */}
      <div className="overflow-x-auto border-b border-slate-700">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-700">
              <th className="text-left px-3 py-2 text-slate-400 font-semibold text-xs">{t('player')}</th>
              <th className="text-center px-2 py-2 text-green-400 font-semibold text-xs">{t('whileLeading')}</th>
              <th className="text-center px-2 py-2 text-yellow-400 font-semibold text-xs">{t('whileTied')}</th>
              <th className="text-center px-2 py-2 text-red-400 font-semibold text-xs">{t('whileTrailing')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('errorsLabel')}</th>
            </tr>
          </thead>
          <tbody>
            {data.map(({ player, e }) => (
              <tr key={player.id} className="border-b border-slate-700/50">
                <td className="px-3 py-2 text-white text-xs">
                  {player.name} <span className="text-slate-500">#{player.number}</span>
                </td>
                <td className="text-center px-2 py-2 text-green-400">{e.leading}</td>
                <td className="text-center px-2 py-2 text-yellow-400">{e.tied}</td>
                <td className="text-center px-2 py-2 text-red-400">{e.trailing}</td>
                <td className="text-center px-2 py-2 text-slate-300 font-bold">{e.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Chart */}
      {chartData.length > 0 && (
        <div className="p-3">
          <ResponsiveContainer width="100%" height={h}>
            <BarChart layout="vertical" data={chartData} margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <YAxis type="category" dataKey="name" tick={{ fill: '#e2e8f0', fontSize: 12 }} width={72} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
              <Bar dataKey={t('whileLeading')}  stackId="e" fill="#22c55e" />
              <Bar dataKey={t('whileTied')}     stackId="e" fill="#f59e0b" />
              <Bar dataKey={t('whileTrailing')} stackId="e" fill="#ef4444" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

// ── Momentum & pressure phases ────────────────────────────────────────────────
function MomentumPhasesSection({ sets, setIndexOffset = 0, homeTeamName, opponentName, players, t }) {
  const playerName = useMemo(() => Object.fromEntries(players.map(p => [p.id, `#${p.number} ${p.name}`])), [players]);
  const perSet = useMemo(() => sets.map((set, idx) => {
    const rallies = setRallies(set);
    return { setNum: setIndexOffset + idx + 1, rallies, phases: findPhases(rallies), summary: runSummary(rallies) };
  }).filter(s => s.rallies.length > 0), [sets, setIndexOffset]);
  if (!perSet.length) return null;

  const lineup = ids => (ids
    ? ids.map((id, i) => <span key={id}>{i > 0 && ', '}<bdi>{playerName[id] ?? '?'}</bdi></span>)
    : t('noLineupData'));
  const signed = n => (n > 0 ? `+${n}` : String(n));

  return (
    <Card>
      <SectionHeader title={t('momentumPhasesTitle')} icon={TrendingUp} />
      <div className="px-4 pt-2 text-slate-500 text-[11px]">{t('momentumPhasesHint')}</div>
      {perSet.map(({ setNum, phases, summary }) => {
        const list = [...phases.good, ...phases.pressure].sort((a, b) => a.start - b.start);
        return (
          <div key={setNum} className="px-4 py-3 border-b border-slate-700/50 last:border-0">
            <div className="text-slate-300 text-xs font-bold uppercase tracking-wider mb-2">{t('setLabel')} {setNum}</div>
            {/* per-set summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3" data-set-summary={setNum}>
              <MiniStat label={t('biggestRunOf', { team: homeTeamName })} value={summary.biggestHome || '—'} color="text-green-400" />
              <MiniStat label={t('biggestRunOf', { team: opponentName })} value={summary.biggestOpp || '—'} color="text-red-400" />
              <MiniStat label={t('brokeTheirRuns')} value={summary.brokeTheirRuns} color="text-sky-400" />
              <MiniStat label={t('extendedOurRuns')} value={summary.extendedOurRuns} color="text-emerald-400" />
            </div>
            {list.length === 0 ? (
              <div className="text-slate-500 text-xs">{t('noPhases')}</div>
            ) : (
              <ul className="space-y-1.5">
                {list.map((p, i) => (
                  <li key={i} className="text-xs" data-phase={p.kind}>
                    <div className={p.kind === 'good' ? 'text-green-300' : 'text-red-300'}>
                      <span className="font-semibold">{p.kind === 'good' ? t('goodMomentum') : t('pressurePhase')}</span>
                      {': '}{t('setLabel')} {setNum}, <bdi dir="ltr">{p.from.home}-{p.from.opp} → {p.to.home}-{p.to.opp} ({signed(p.net)})</bdi>
                    </div>
                    <div className="text-slate-500 text-[11px]">{t('onCourt')}: {lineup(p.lineup)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </Card>
  );
}

// ── Opponent errors (points we got from their mistakes) ───────────────────────
function OpponentErrorsSection({ allEvents, opponentName, t }) {
  const counts = useMemo(() => calcOpponentErrors(allEvents), [allEvents]);
  if (!counts.total && !counts.unspecified) return null;
  const rows = OPPONENT_ERROR_REASONS.map(r => ({ key: r.type, label: t(r.labelKey), count: counts[r.type] }));
  const max = Math.max(1, ...rows.map(r => r.count));
  return (
    <Card>
      <SectionHeader
        title={t('opponentErrorsTitle', { team: opponentName })}
        icon={AlertTriangle}
        action={<span className="text-green-400 text-xs font-bold tabular-nums">{t('pointsForUs', { n: counts.total })}</span>}
      />
      <div className="p-4 space-y-2.5">
        {rows.map(r => (
          <div key={r.key}>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-300">{r.label}</span>
              <span className="text-slate-400 tabular-nums">
                {r.count}{counts.total > 0 ? ` (${Math.round(r.count / counts.total * 100)}%)` : ''}
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-700 overflow-hidden">
              <div className="h-full rounded-full bg-green-600" style={{ width: `${r.count / max * 100}%` }} />
            </div>
          </div>
        ))}
        {counts.unspecified > 0 && (
          <div className="text-slate-500 text-[11px] pt-1">{t('oppErrUnspecified', { n: counts.unspecified })}</div>
        )}
      </div>
    </Card>
  );
}

// ── Front Row Combination Analysis ────────────────────────────────────────────
function FrontRowComboSection({ combos, t }) {
  if (!combos.length) {
    return (
      <Card>
        <SectionHeader title={t('frontRowAnalysis')} icon={Shield} />
        <div className="p-4 text-slate-500 text-sm text-center">{t('noFrontRowData')}</div>
      </Card>
    );
  }

  const sorted = [...combos].sort((a, b) => {
    if (a.attackEff === null) return 1;
    if (b.attackEff === null) return -1;
    return b.attackEff - a.attackEff;
  });

  const eligible = sorted.filter(c => c.rallies > 2);
  const bestKey  = eligible[0]?.names.join('|') ?? null;
  const worstKey = eligible.length > 1 ? eligible[eligible.length - 1].names.join('|') : null;

  return (
    <Card>
      <SectionHeader title={t('frontRowAnalysis')} icon={Shield} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-700">
              <th className="text-left px-3 py-2 text-slate-400 font-semibold text-xs">{t('frontRowCombo')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('attackPctCol')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('blockPctCol')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('ralliesCol')}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((c, i) => {
              const key = c.names.join('|');
              const isBest  = key === bestKey;
              const isWorst = key === worstKey;
              const isSmall = c.rallies <= 2;
              return (
                <tr key={i} className={`border-b border-slate-700/50 ${
                  isBest ? 'bg-green-900/20' : isWorst ? 'bg-red-900/20' : ''
                }`}>
                  <td className="px-3 py-2">
                    <div className="text-white text-xs font-medium">{c.names.join(' + ')}</div>
                    {isSmall && (
                      <div className="text-yellow-500 text-[10px] flex items-center gap-1 mt-0.5">
                        <AlertTriangle size={10} /> {t('smallSample')}
                      </div>
                    )}
                  </td>
                  <td className="text-center px-2 py-2">
                    <span className={`font-bold text-xs ${isBest ? 'text-green-400' : isWorst ? 'text-red-400' : 'text-slate-300'}`}>
                      <EffValue eff={c.attackEff} attempts={c.attackAttempts} />
                    </span>
                  </td>
                  <td className="text-center px-2 py-2 text-slate-300 text-xs">
                    {pctStr(c.blockStopPct, c.blockStopped, c.blockAttempts)}
                  </td>
                  <td className="text-center px-2 py-2 text-slate-400 text-xs tabular-nums">{c.rallies}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ── Blocking Zone Weakness Analysis ───────────────────────────────────────────
const ZONE_LABEL_KEYS = {
  antennaLeft:  'antennaLeft',
  zone43:       'zone43',
  center:       'centerZone',
  zone32:       'zone32',
  antennaRight: 'antennaRight',
};

function zoneSeverityClasses(sharePct, count) {
  if (count === 0) return 'bg-slate-700/30 text-slate-500 border-slate-700';
  if (sharePct >= 30) return 'bg-red-900/40 text-red-300 border-red-700/50';
  if (sharePct >= 15) return 'bg-orange-900/40 text-orange-300 border-orange-700/50';
  return 'bg-green-900/30 text-green-300 border-green-700/50';
}

function BlockingZoneSection({ zoneStats, combos, t }) {
  const { zones, totalScored } = zoneStats;

  if (!totalScored) {
    return (
      <Card>
        <SectionHeader title={t('blockingZoneAnalysis')} icon={MapPin} />
        <div className="p-4 text-slate-500 text-sm text-center">{t('noBlockingZoneData')}</div>
      </Card>
    );
  }

  const worst = [...zones].sort((a, b) => b.sharePct - a.sharePct)[0];
  const comboTotals = Object.fromEntries(combos.map(c => [c.names.join('|'), c.blockScoredAgainst]));

  return (
    <Card>
      <SectionHeader title={t('blockingZoneAnalysis')} icon={MapPin} />

      {/* Visual court diagram — physical layout, always LTR */}
      <div className="p-3">
        <div className="flex items-center gap-1.5 mb-2" dir="ltr">
          <div className="flex-1 h-0.5 bg-yellow-500/50 rounded" />
          <span className="text-[9px] font-bold text-yellow-500/70 tracking-widest uppercase">{t('netLabel')}</span>
          <div className="flex-1 h-0.5 bg-yellow-500/50 rounded" />
        </div>
        <div className="grid grid-cols-5 gap-1.5" dir="ltr">
          {zones.map(z => (
            <div key={z.zoneId} className={`rounded-lg border px-1 py-2.5 text-center ${zoneSeverityClasses(z.sharePct, z.count)}`}>
              <div className="text-[9px] font-semibold leading-tight">{t(ZONE_LABEL_KEYS[z.zoneId])}</div>
              <div className="font-black text-lg tabular-nums mt-1">{z.count}</div>
              <div className="text-[9px] opacity-80">{z.sharePct}%</div>
            </div>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto border-t border-slate-700">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-700">
              <th className="text-left px-3 py-2 text-slate-400 font-semibold text-xs">{t('zoneCol')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('scoredCol')}</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold text-xs">{t('shareCol')}</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold text-xs">{t('frontRowCombo')}</th>
            </tr>
          </thead>
          <tbody>
            {zones.map(z => (
              <tr key={z.zoneId} className="border-b border-slate-700/50">
                <td className="px-3 py-2 text-white text-xs">{t(ZONE_LABEL_KEYS[z.zoneId])}</td>
                <td className="text-center px-2 py-2 text-red-400 font-bold">{z.count}</td>
                <td className="text-center px-2 py-2 text-slate-300 text-xs">{z.sharePct}%</td>
                <td className="px-2 py-2 text-slate-400 text-xs">
                  {z.topCombo ? `${z.topCombo.names.join(' + ')} (${z.topCombo.count}×)` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Insights */}
      {worst && worst.count > 0 && (
        <div className="mx-4 mb-3 mt-3 px-3 py-2.5 bg-red-950/40 border border-red-800/40 rounded-xl space-y-1.5">
          <p className="text-red-300 text-xs leading-relaxed">
            {t('weakestZoneInsightTpl', {
              zone: t(ZONE_LABEL_KEYS[worst.zoneId]),
              pct: worst.sharePct,
              count: worst.count,
              total: totalScored,
            })}
          </p>
          {worst.topCombo && (() => {
            const comboTotal = comboTotals[worst.topCombo.names.join('|')] || worst.topCombo.count;
            return (
              <p className="text-red-300/80 text-xs leading-relaxed">
                {t('zoneComboInsightTpl', {
                  names: worst.topCombo.names.join(' + '),
                  zone: t(ZONE_LABEL_KEYS[worst.zoneId]),
                  count: worst.topCombo.count,
                  total: comboTotal,
                  pct: Math.round(worst.topCombo.count / comboTotal * 100),
                })}
              </p>
            );
          })()}
        </div>
      )}
      <div className="px-4 pb-3 text-slate-600 text-[10px]">{t('blockingZoneMethodNote')}</div>
    </Card>
  );
}

// ── Team Statistics ───────────────────────────────────────────────────────────
function TeamStatistics({ teamStats, t }) {
  const items = [
    { label: t('totalPoints2'),       value: teamStats.totalPoints,        color: 'text-green-400' },
    { label: t('attAttempts'),        value: teamStats.totalAttackAttempts, color: 'text-white' },
    { label: t('killsLabel'),         value: teamStats.totalAttackWins,     color: 'text-blue-400' },
    { label: t('teamAttackPctLabel'), value: <EffValue eff={teamStats.teamAttackEff} attempts={teamStats.totalAttackAttempts} showAttempts={false} />, color: 'text-blue-400' },
    { label: t('team2ndBallPct'),     value: <EffValue eff={teamStats.team2ndEff} attempts={teamStats.total2ndAttempts} showAttempts={false} />, color: 'text-green-400' },
    { label: t('team3rdBallPct'),     value: <EffValue eff={teamStats.team3rdEff} attempts={teamStats.total3rdAttempts} showAttempts={false} />, color: 'text-purple-400' },
    { label: t('totalErrors2'),       value: teamStats.totalErrors,         color: 'text-red-400' },
    { label: t('totalBlockTouches'), value: teamStats.totalBlockTouches,   color: 'text-yellow-400' },
    { label: t('acesLabel'),          value: teamStats.totalAces,           color: 'text-yellow-400' },
  ];

  return (
    <Card>
      <SectionHeader title={t('teamStatistics')} />
      <div className="grid grid-cols-3 divide-x divide-y divide-slate-700">
        {items.map((item, i) => (
          <MiniStat key={i} label={item.label} value={item.value} color={item.color} />
        ))}
      </div>
    </Card>
  );
}

// ── Error Breakdown Chart ─────────────────────────────────────────────────────
function ErrorBreakdownChart({ allEvents, sets, t }) {
  const data = useMemo(() => {
    const tags = boardErrorTags(sets);
    const counts = ERROR_TYPE_DEFS.map(def => ({
      ...def,
      label: t(def.labelKey),
      count: allEvents.filter(e => e.type === def.type).length + tags.filter(tg => tg.type === def.type).length,
    }));
    const total = counts.reduce((s, d) => s + d.count, 0);
    return counts
      .map(d => ({
        ...d,
        pct: total > 0 ? Math.round(d.count / total * 100) : 0,
        countLabel: `${d.count} (${total > 0 ? Math.round(d.count / total * 100) : 0}%)`,
      }))
      .filter(d => d.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [allEvents, sets, t]);

  if (!data.length) return null;

  const totalErrors = data.reduce((s, d) => s + d.count, 0);
  const top = data[0];

  const chartData = data.map(d => ({ name: d.label, count: d.count, countLabel: d.countLabel, pct: d.pct, directPts: d.directPts }));
  const h = Math.max(data.length * 48 + 20, 100);

  return (
    <Card>
      <SectionHeader
        title={t('errorBreakdown')}
        icon={AlertTriangle}
        action={
          <span className="text-red-400 text-xs font-bold tabular-nums">
            {t('totalErrorsCount')}: {totalErrors}
          </span>
        }
      />
      <div className="px-3 pt-3 pb-1">
        <ResponsiveContainer width="100%" height={h}>
          <BarChart layout="vertical" data={chartData} margin={{ left: 4, right: 72, top: 2, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 10 }} />
            <YAxis
              type="category"
              dataKey="name"
              tick={{ fill: '#fca5a5', fontSize: 11 }}
              width={108}
            />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              formatter={(value, _, props) => [
                `${value} (${props.payload.pct}%)${props.payload.directPts ? '' : ' *'}`,
                t('errorsLabel'),
              ]}
            />
            <Bar dataKey="count" radius={[0, 4, 4, 0]}>
              {chartData.map((_, i) => (
                <Cell key={i} fill={ERROR_RED_RAMP[Math.min(i, ERROR_RED_RAMP.length - 1)]} />
              ))}
              <LabelList
                dataKey="countLabel"
                position="right"
                style={{ fill: '#fca5a5', fontSize: 11, fontWeight: 600 }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {!data.some(d => !d.directPts && d.count > 0) ? null : (
        <div className="px-4 pb-1 text-slate-600 text-[10px]">* {t('blockMistakeNoPts')}</div>
      )}
      {top && (
        <div className="mx-4 mb-4 mt-2 px-3 py-2.5 bg-red-950/40 border border-red-800/40 rounded-xl">
          <p className="text-red-300 text-xs leading-relaxed">
            {t('errorInsightTpl', { type: top.label, count: top.count, pct: top.pct })}
          </p>
        </div>
      )}
    </Card>
  );
}

// ── Detailed Player Stats (expandable) ────────────────────────────────────────
function DetailedPlayerStats({ playerAdvancedList, players, t }) {
  const [expanded, setExpanded] = useState(null);

  return (
    <Card>
      <SectionHeader title={t('detailedPlayerStats')} />
      <div className="divide-y divide-slate-700">
        {playerAdvancedList.map(({ player, stats }) => {
          const isOpen = expanded === player.id;
          return (
            <div key={player.id}>
              <button
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-700/30 transition-colors"
                onClick={() => setExpanded(isOpen ? null : player.id)}
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-xs font-bold text-white">
                    {player.number}
                  </div>
                  <div className="text-left">
                    <div className="text-white text-sm font-medium">{player.name}</div>
                    <div className="text-slate-500 text-xs">{player.position}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-green-400 font-bold text-sm">{stats.totalPoints} <span className="text-slate-500 font-normal text-xs">{t('ptsLabel')}</span></div>
                    <div className="text-red-400 text-xs">{stats.totalMistakes} {t('errorsLabel')}</div>
                  </div>
                  {isOpen ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                </div>
              </button>

              {isOpen && (
                <div className="bg-slate-900/40 border-t border-slate-700/50 px-4 py-3 space-y-3">
                  {/* Attack rows */}
                  <div className="text-slate-400 text-[10px] uppercase tracking-wider mb-1">{t('catAttack')}</div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-slate-800 rounded-lg p-2">
                      <div className="text-slate-400">{t('secondBallWins')}</div>
                      <div className="text-blue-400 font-bold"><EffValue eff={stats.attackEff2nd} attempts={stats.attempts2nd} /></div>
                    </div>
                    <div className="bg-slate-800 rounded-lg p-2">
                      <div className="text-slate-400">{t('thirdBallWins')}</div>
                      <div className="text-green-400 font-bold"><EffValue eff={stats.attackEff3rd} attempts={stats.attempts3rd} /></div>
                    </div>
                    <div className="bg-slate-800 rounded-lg p-2">
                      <div className="text-slate-400">{t('overallAttPct')}</div>
                      <div className="text-white font-bold"><EffValue eff={stats.attackEff} attempts={stats.totalAttackAttempts} /></div>
                    </div>
                    <div className="bg-slate-800 rounded-lg p-2">
                      <div className="text-slate-400">{t('attackErrors')}</div>
                      <div className="text-red-400 font-bold">{stats.totalAttackErrors}</div>
                      <div className="text-slate-600 text-[10px]">{t('outLabel')} {stats.attackOut} · {t('blkdLabel')} {stats.attackBlocked}</div>
                    </div>
                  </div>

                  {/* Serve + Defense */}
                  <div className="text-slate-400 text-[10px] uppercase tracking-wider mt-2 mb-1">{t('catServe')} / {t('catDefense')}</div>
                  <div className="flex gap-4">
                    <div className="flex gap-4 flex-wrap text-xs">
                      <div><span className="text-yellow-400 font-bold">{stats.aces}</span> <span className="text-slate-500">{t('acesLabel')}</span></div>
                      <div><span className="text-red-400 font-bold">{stats.serveErrors}</span> <span className="text-slate-500">{t('srvLabel')}</span></div>
                      <div><span className="text-blue-400 font-bold">{stats.blocks}</span> <span className="text-slate-500">{t('blocksLabel')}</span></div>
                      <div><span className="text-slate-300 font-bold">{stats.blockTouches}</span> <span className="text-slate-500">{t('totalBlockTouches')}</span></div>
                      <div><span className="text-red-400 font-bold">{stats.defenseError}</span> <span className="text-slate-500">{t('defLabel')}-</span></div>
                      <div><span className="text-red-400 font-bold">{stats.setError}</span> <span className="text-slate-500">{t('setStatsLabel')}-</span></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ── Full Event Log ────────────────────────────────────────────────────────────
function EventLogSection({ currentMatch, selectedSetIdx, players, t }) {
  const [open, setOpen] = useState(false);
  const playerMap = Object.fromEntries(players.map(p => [p.id, p]));

  const allEvents = currentMatch.sets.flatMap((set, si) =>
    selectedSetIdx !== null && si !== selectedSetIdx ? [] : (set.events || []).map(e => ({
      ...e,
      setNum: si + 1,
      taggedErrors: findDrawingForEvent(set, e)?.playerErrors || [],
      taggedGood: findDrawingForEvent(set, e)?.playerPositive || [],
    }))
  );

  if (!allEvents.length) return null;

  return (
    <Card>
      <button
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-700/20 transition-colors"
        onClick={() => setOpen(o => !o)}
      >
        <div className="flex items-center gap-2">
          <span className="text-slate-200 font-semibold text-sm">{t('eventLog')}</span>
          <span className="text-slate-500 text-xs">({allEvents.length})</span>
        </div>
        {open ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
      </button>

      {open && (
        <div className="border-t border-slate-700 divide-y divide-slate-700/50 max-h-96 overflow-y-auto">
          {allEvents.map((ev, i) => {
            const p = ev.playerId ? playerMap[ev.playerId] : null;
            const isManual    = ev.type === 'manual_score';
            const isHomeScore = HOME_SCORE_EVENTS.has(ev.type) || (isManual && ev.scoringTeam === 'home');
            const isOppScore  = OPPONENT_SCORE_EVENTS.has(ev.type) || (isManual && ev.scoringTeam === 'opponent');
            return (
              <div key={i} className="px-3 py-2 text-xs">
              <div className="flex items-center gap-3">
                <div className="text-slate-600 w-5 text-right font-mono">{i + 1}</div>
                <div className="text-slate-600 text-[10px] w-8">S{ev.setNum}</div>
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  isHomeScore ? 'bg-green-500' : isOppScore ? 'bg-red-500' : 'bg-slate-600'
                }`} />
                <div className="flex-1 min-w-0">
                  {isManual ? (
                    <span className={isHomeScore ? 'text-green-300' : 'text-red-300'}>{describeManualScore(ev, currentMatch, t)}</span>
                  ) : ev.type === 'defence_excellent' ? (
                    <span className="text-green-300">{describeExcellentDefence(ev, p, t)}</span>
                  ) : (
                    <>
                      <span className="text-slate-300">{p ? p.name : '—'}</span>
                      <span className="text-slate-500 ml-2">
                        {scoutEventLabelKey(ev) ? t(scoutEventLabelKey(ev)) : EVENT_TYPE_I18N_KEY[ev.type] ? t(EVENT_TYPE_I18N_KEY[ev.type]) : ev.type}
                      </span>
                    </>
                  )}
                </div>
                <div className="text-slate-400 font-mono text-[10px] tabular-nums">
                  {ev.homeScore ?? '?'}–{ev.opponentScore ?? '?'}
                </div>
              </div>
              {/* Player errors tagged on the manual +1 court popup */}
              {ev.taggedGood.map((pg, j) => {
                const tp = playerMap[pg.playerId];
                return (
                  <div key={`g${j}`} className="ps-16 text-[10px] text-green-300 truncate">
                    ✓ {tp ? `#${tp.number} ${tp.name}` : '—'} · {describePositiveTag(pg, t)}
                  </div>
                );
              })}
              {ev.taggedErrors.map((pe, j) => {
                const tp = playerMap[pe.playerId];
                return (
                  <div key={j} className="ps-16 text-[10px] text-red-300 truncate">
                    ✕ {tp ? `#${tp.number} ${tp.name}` : '—'} · {t(playerErrorLabelKey(pe.errorType) ?? pe.errorType)}
                  </div>
                );
              })}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

// ── Main AnalysisTab component ────────────────────────────────────────────────
// selectedSetIdx comes from the global set filter on StatsPage (null = all sets)
// readOnly (public share page): cached AI insights are shown, generating new ones is not
export default function AnalysisTab({ currentMatch, selectedSetIdx = null, readOnly = false, scouting = false, t }) {
  const dispatch = useOptionalMatch()?.dispatch;
  const players = currentMatch.homeTeam.players;

  const filteredSets = useMemo(() =>
    selectedSetIdx === null ? currentMatch.sets : [currentMatch.sets[selectedSetIdx]].filter(Boolean),
    [currentMatch.sets, selectedSetIdx]
  );

  const filteredEvents = useMemo(
    () => filteredSets.flatMap(s => s.events || []),
    [filteredSets]
  );

  // ── All computed stats use filteredEvents ───────────────────────────────────
  const playerAdvancedList = useMemo(() =>
    players.map(p => ({ player: p, stats: calcAdvancedPlayerStats(p.id, filteredEvents, filteredSets) })),
    [players, filteredEvents, filteredSets]
  );

  const ranked     = useMemo(() => rankByContribution(playerAdvancedList), [playerAdvancedList]);
  const bestPlayer = useMemo(() => pickBestPlayer(ranked), [ranked]);

  const teamStats       = useMemo(() => calcAdvancedTeamStats(players, filteredEvents), [players, filteredEvents]);
  const momentum        = useMemo(() => calcMomentum(filteredEvents), [filteredEvents]);
  const serveOutcomes   = useMemo(() => calcServeOutcomes(filteredSets), [filteredSets]);
  const teamClutch      = useMemo(() => calcTeamClutch(filteredSets), [filteredSets]);

  const clutchMap = useMemo(() => {
    const m = {};
    players.forEach(p => { m[p.id] = calcClutchStats(p.id, filteredEvents, filteredSets); });
    return m;
  }, [players, filteredEvents, filteredSets]);

  const errorStateMap = useMemo(() => {
    const m = {};
    players.forEach(p => { m[p.id] = calcErrorByGameState(p.id, filteredEvents, filteredSets); });
    return m;
  }, [players, filteredEvents, filteredSets]);

  const frontRowCombos  = useMemo(() => calcFrontRowCombos(players, filteredEvents), [players, filteredEvents]);
  const blockingZoneStats = useMemo(() => calcBlockingZoneStats(filteredSets, players), [filteredSets, players]);

  // ── AI insights ─────────────────────────────────────────────────────────────
  const setKey = selectedSetIdx === null ? 'all' : String(selectedSetIdx);

  const [insights, setInsights]       = useState(null);
  const [aiGeneratedAt, setAiGeneratedAt] = useState(null);
  const [aiLoading, setAiLoading]     = useState(false);
  const [aiError, setAiError]         = useState(null);
  const [aiNoKey, setAiNoKey]         = useState(false);

  // Sync from cache whenever setKey or the cached data changes
  useEffect(() => {
    const cached = currentMatch.aiInsightsBySet?.[setKey] ?? null;
    setInsights(cached);
    setAiGeneratedAt(cached ? (currentMatch.aiInsightsGeneratedAt?.[setKey] ?? null) : null);
    setAiError(null);
    setAiNoKey(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setKey, currentMatch.aiInsightsBySet]);

  const generateInsights = useCallback(async () => {
    setAiLoading(true);
    setAiError(null);
    setAiNoKey(false);
    try {
      const result = await fetchAIInsights({
        homeTeam:     currentMatch.homeTeam.name,
        opponentTeam: currentMatch.opponentTeam.name,
        setLabel:     selectedSetIdx !== null ? `Set ${selectedSetIdx + 1}` : 'All Sets',
        team:         teamStats,
        playersSummary: playerAdvancedList.map(({ player, stats }) => ({
          name: player.name, number: player.number, ...stats,
        })),
        momentum,
        clutchStats: players.map(p => ({ name: p.name, ...clutchMap[p.id] })),
        errorStats:  players.map(p => ({ name: p.name, ...errorStateMap[p.id] })),
      });
      dispatch({ type: 'SAVE_AI_INSIGHTS', setKey, insights: result, generatedAt: Date.now() });
    } catch (err) {
      if (err.message === 'NO_KEY') {
        setAiNoKey(true);
      } else {
        console.error('[AI Insights] fetch failed:', err.message);
        setAiError(err.message);
      }
    } finally {
      setAiLoading(false);
    }
  }, [currentMatch, teamStats, playerAdvancedList, momentum, clutchMap, errorStateMap, players, setKey, dispatch]);

  return (
    <div className="space-y-4">

      {/* 1. Match Score Banner */}
      <MatchScoreHeader currentMatch={currentMatch} t={t} />

      {/* Scouting matches log only points: no error / contribution sections */}
      {!scouting && (<>
      {/* 2. Summary Cards */}
      <SummaryCards
        teamStats={teamStats}
        bestPlayer={bestPlayer}
        momentum={momentum}
        serveOutcomes={serveOutcomes}
        t={t}
      />

      {/* 3. AI Insights */}
      <AIInsightsSection
        insights={insights}
        loading={aiLoading}
        error={aiError}
        noKey={aiNoKey}
        generatedAt={aiGeneratedAt}
        outdated={(currentMatch.aiInsightsStatsVersion?.[setKey] ?? 1) < STATS_VERSION}
        onGenerate={readOnly ? null : generateInsights}
        t={t}
      />

      {/* 3. Player Attack Efficiency chart */}
      <AttackEfficiencyChart playerAdvancedList={playerAdvancedList} t={t} />

      {/* 4. Player Contribution Table */}
      <PlayerContributionTable ranked={ranked} bestPlayer={bestPlayer} t={t} />

      {/* 5. Attack Distribution */}
      <AttackDistributionChart playerAdvancedList={playerAdvancedList} t={t} />

      </>)}

      {/* 6. Score Timeline — per-set charts */}
      <ScoreTimelineChart
        sets={filteredSets}
        setIndexOffset={selectedSetIdx ?? 0}
        homeTeamName={currentMatch.homeTeam.name}
        opponentName={currentMatch.opponentTeam.name}
        players={players}
        t={t}
      />

      {/* 6b. Momentum & pressure phases */}
      <MomentumPhasesSection
        sets={filteredSets}
        setIndexOffset={selectedSetIdx ?? 0}
        homeTeamName={currentMatch.homeTeam.name}
        opponentName={currentMatch.opponentTeam.name}
        players={players}
        t={t}
      />

      {/* 7. Momentum */}
      <MomentumSection momentum={momentum} homeTeamName={currentMatch.homeTeam.name} t={t} />

      {!scouting && (<>
      {/* 8. Clutch Analysis */}
      <ClutchSection
        playerAdvancedList={playerAdvancedList}
        clutchMap={clutchMap}
        teamClutch={teamClutch}
        t={t}
      />

      {/* 9. Error Analysis */}
      <ErrorAnalysisSection
        playerAdvancedList={playerAdvancedList}
        errorStateMap={errorStateMap}
        t={t}
      />

      {/* 10. Front Row Combination Analysis */}
      <FrontRowComboSection combos={frontRowCombos} t={t} />

      {/* 10b. Where the opponent attacks — the drawn lines, tap one for that rally's board */}
      <AttackHeatmapSection currentMatch={currentMatch} sets={filteredSets} t={t} />

      {/* 11. Blocking Zone Weakness Analysis */}
      <BlockingZoneSection zoneStats={blockingZoneStats} combos={frontRowCombos} t={t} />

      {/* 12. Team Statistics */}
      <TeamStatistics teamStats={teamStats} t={t} />

      {/* 13. Error Breakdown */}
      <ErrorBreakdownChart allEvents={filteredEvents} sets={filteredSets} t={t} />

      </>)}

      {/* 13b. Opponent errors */}
      <OpponentErrorsSection allEvents={filteredEvents} opponentName={currentMatch.opponentTeam.name} t={t} />

      {!scouting && (<>
      {/* 14. Detailed Player Stats */}
      <DetailedPlayerStats playerAdvancedList={playerAdvancedList} players={players} t={t} />

      </>)}

      {/* 15. Full Event Log */}
      <EventLogSection currentMatch={currentMatch} selectedSetIdx={selectedSetIdx} players={players} t={t} />

    </div>
  );
}
