import { calcPlayerStats, calcSetStats } from './stats';
import { EVENT_CONFIG } from './constants';
import { isScoutingMatch, scoutingReport, scoutEventLabelKey } from './scouting';

// 'Hit' / 'Tip over the block' for an event's board drawing ('' when it has none);
// drawings without attackType (all older ones) count as hits
function attackTypeFor(set, ev) {
  const d = [...(set.attackDrawings || []), ...(set.blockingDrawings || [])].find(x => x.eventId === ev.id);
  if (!d || !(d.paths?.length || d.ballLanding)) return '';
  return d.attackType === 'tip' ? 'Tip over the block' : 'Hit';
}

const SCOUT_LOG_LABEL = { scoutAttackPoint: 'Attack point', scoutAcePoint: 'Ace', scoutBlockPoint: 'Block point', scoutOppErrorPoint: 'Opponent error' };

export async function exportToExcel(match, selectedSetIdx = null) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Match summary sheet
  const summaryData = [
    ['Match Summary'],
    ['Date', new Date(match.date).toLocaleDateString()],
    ['Home Team', match.homeTeam.name],
    ['Opponent', match.opponentTeam.name],
    [],
    ['Set', 'Home Score', 'Opponent Score', 'Winner'],
    ...match.sets.map((s, i) => [
      `Set ${i + 1}`,
      s.homeScore,
      s.opponentScore,
      s.winner === 'home' ? match.homeTeam.name : match.opponentTeam.name,
    ]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

  // Player stats sheet
  const allEvents = match.sets.flatMap(s => s.events || []);
  const players = match.homeTeam.players;
  const statsRows = [
    ['Player', '#', 'Position', 'Points', 'Kills(2nd)', 'Kills(3rd)', 'Att Eff', 'Aces', 'Serve%', 'Def%', 'Blocks', 'Digs', 'Exc. Def', 'Set%', 'Out', 'Blocked', 'Errors'],
    ...players.map(p => {
      const s = calcPlayerStats(p.id, allEvents, match.sets);
      return [
        p.name, p.number, p.position,
        s.points, s.attackKills2nd, s.attackKills3rd,
        s.attackEfficiency !== null ? s.attackEfficiency.toFixed(3) : '-',
        s.aces,
        s.servePct !== null ? `${s.servePct}%` : '-',
        s.defensePct !== null ? `${s.defensePct}%` : '-',
        s.blocks, s.defenseSuccess, s.excellentDefences,
        s.setPct !== null ? `${s.setPct}%` : '-',
        s.attackOut, s.attackBlocked, s.errors,
      ];
    }),
  ];
  if (isScoutingMatch(match)) {
    // Scouting: points / directions / how they lose points instead of error stats
    const r = scoutingReport(match, selectedSetIdx);
    const aoa = [
      ['Scouting report', match.homeTeam.name, r.setsLabel],
      [],
      [`Points by player (${r.teamPoints} team points)`],
      r.points.head, ...r.points.rows,
      [],
      ['Attack zones by player (landing spots)'],
      r.zones.head, ...r.zones.rows,
      [],
      ['Insights'], ...r.insights.map(x => [x]),
      [],
      [`How they lose points (${r.lost.total})`],
      r.lost.head, ...r.lost.rows,
      [],
      r.lost.zoneHead, r.lost.zoneRow,
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Scouting');
  } else {
    const statsSheet = XLSX.utils.aoa_to_sheet(statsRows);
    XLSX.utils.book_append_sheet(wb, statsSheet, 'Player Stats');
  }

  // Events log sheet
  const eventRows = [
    ['Set', 'Time', 'Player', 'Event', 'Home Score', 'Opp Score', 'Attack type'],
    ...match.sets.flatMap((set, si) =>
      (set.events || []).map(e => {
        const player = players.find(p => p.id === e.playerId);
        const eventConf = EVENT_CONFIG.find(c => c.type === e.type);
        return [
          si + 1,
          new Date(e.timestamp).toLocaleTimeString(),
          player ? `${player.name} (#${player.number})` : 'Unknown',
          SCOUT_LOG_LABEL[scoutEventLabelKey(e)] ?? (eventConf ? eventConf.label : e.type),
          e.homeScore,
          e.opponentScore,
          attackTypeFor(set, e),
        ];
      })
    ),
  ];
  const eventsSheet = XLSX.utils.aoa_to_sheet(eventRows);
  XLSX.utils.book_append_sheet(wb, eventsSheet, 'Events Log');

  const filename = `${match.homeTeam.name}_vs_${match.opponentTeam.name}_${new Date(match.date).toISOString().split('T')[0]}.xlsx`;
  XLSX.writeFile(wb, filename);
}

export async function exportToPDF(match, selectedSetIdx = null) {
  const { default: jsPDF } = await import('jspdf');
  // jspdf-autotable v5 only self-registers on a global window.jsPDF — attach it explicitly
  const { applyPlugin } = await import('jspdf-autotable');
  applyPlugin(jsPDF);

  const doc = new jsPDF();
  const dateStr = new Date(match.date).toLocaleDateString();

  // Title
  doc.setFontSize(20);
  doc.setTextColor(30, 58, 95);
  doc.text('Catchball Match Report', 105, 20, { align: 'center' });

  doc.setFontSize(14);
  doc.setTextColor(60, 60, 60);
  doc.text(`${match.homeTeam.name} vs ${match.opponentTeam.name}`, 105, 32, { align: 'center' });
  doc.setFontSize(11);
  doc.text(`Date: ${dateStr}`, 105, 40, { align: 'center' });

  // Set scores
  let y = 55;
  doc.setFontSize(13);
  doc.setTextColor(20, 20, 20);
  doc.text('Set Results', 14, y);
  y += 8;

  const setRows = match.sets.map((s, i) => [
    `Set ${i + 1}`,
    `${s.homeScore} - ${s.opponentScore}`,
    s.winner === 'home' ? match.homeTeam.name : match.opponentTeam.name,
  ]);

  doc.autoTable({
    startY: y,
    head: [['Set', 'Score', 'Winner']],
    body: setRows,
    theme: 'striped',
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14 },
  });

  if (isScoutingMatch(match)) {
    const r = scoutingReport(match, selectedSetIdx);
    const table = (title, head, body) => {
      y = doc.lastAutoTable.finalY + 12;
      if (y > 260) { doc.addPage(); y = 20; }
      doc.setFontSize(13);
      doc.text(title, 14, y);
      doc.autoTable({ startY: y + 4, head: [head], body, theme: 'striped', headStyles: { fillColor: [15, 118, 110] }, margin: { left: 14 }, styles: { fontSize: 9 } });
    };
    table(`Scouting: points by player (${r.setsLabel}, ${r.teamPoints} team points)`, r.points.head, r.points.rows);
    table('Attack zones by player (landing spots)', r.zones.head, r.zones.rows);
    if (r.insights.length) table('Insights', ['Insight'], r.insights.map(x => [x]));
    table(`How they lose points (${r.lost.total})`, r.lost.head, r.lost.rows);
    table('Where the attacks that beat them landed', r.lost.zoneHead, [r.lost.zoneRow]);
    const scoutFile = `${match.homeTeam.name}_scouting_${new Date(match.date).toISOString().split('T')[0]}.pdf`;
    doc.save(scoutFile);
    return;
  }

  // Player stats
  y = doc.lastAutoTable.finalY + 15;
  doc.setFontSize(13);
  doc.text('Player Statistics', 14, y);
  y += 8;

  const allEvents = match.sets.flatMap(s => s.events || []);
  const players = match.homeTeam.players;
  const statsRows = players.map(p => {
    const s = calcPlayerStats(p.id, allEvents, match.sets);
    return [
      `${p.name} (#${p.number})`,
      p.position || '-',
      s.points,
      `${s.attackKills2nd}/${s.attackKills3rd}`,
      s.attackEfficiency !== null ? s.attackEfficiency.toFixed(3) : '-',
      s.aces,
      s.blocks,
      s.excellentDefences,
      s.defensePct !== null ? `${s.defensePct}%` : '-',
      s.errors,
    ];
  });

  doc.autoTable({
    startY: y,
    head: [['Player', 'Pos', 'Pts', 'K2/K3', 'Att Eff', 'Aces', 'Blk', 'Exc. Def', 'Def%', 'Err']],
    body: statsRows,
    theme: 'striped',
    headStyles: { fillColor: [30, 58, 95] },
    margin: { left: 14 },
    styles: { fontSize: 9 },
  });

  // Opponent attacks drawn on the boards: hits vs tips over the block
  const drawn = match.sets.flatMap(s => (s.attackDrawings || []).filter(d => d.side !== 'analyzed' && (d.paths?.length || d.ballLanding)));
  if (drawn.length) {
    const tips = drawn.filter(d => d.attackType === 'tip').length;
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 10,
      head: [['Opponent attacks drawn', 'Hit', 'Tip over the block']],
      body: [[drawn.length, drawn.length - tips, tips]],
      theme: 'striped',
      headStyles: { fillColor: [30, 58, 95] },
      margin: { left: 14 },
      styles: { fontSize: 9 },
    });
  }

  const filename = `${match.homeTeam.name}_vs_${match.opponentTeam.name}_${new Date(match.date).toISOString().split('T')[0]}.pdf`;
  doc.save(filename);
}
