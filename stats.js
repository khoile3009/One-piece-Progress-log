// Stats computation from raw tournament data

function computeStats(tournamentData) {
  const stats = {
    totalEvents: 0,
    totalRounds: 0,
    totalWins: 0,
    totalLosses: 0,
    totalDraws: 0,
    totalByes: 0,
    events: [],
    opponents: {},
    monthlyStats: {},
  };

  for (const { event, history } of tournamentData) {
    if (!history || !history.rounds || history.rounds.length === 0) continue;

    stats.totalEvents++;

    const eventDate = event.start_datetime || '';
    const monthKey = eventDate.substring(0, 7);
    const eventTitle = event.event_series_title || event.title || 'Unknown Event';
    const eventId = event.event_id || event.id || event.eventId;

    if (!stats.monthlyStats[monthKey]) {
      stats.monthlyStats[monthKey] = { wins: 0, losses: 0, draws: 0, events: 0 };
    }
    stats.monthlyStats[monthKey].events++;

    let eventWins = 0, eventLosses = 0, eventDraws = 0;

    for (const round of history.rounds) {
      if (round.is_by_win) {
        stats.totalByes++;
        continue;
      }

      stats.totalRounds++;
      const result = getRoundResult(round);

      if (result === 'win') {
        stats.totalWins++;
        eventWins++;
        stats.monthlyStats[monthKey].wins++;
      } else if (result === 'loss') {
        stats.totalLosses++;
        eventLosses++;
        stats.monthlyStats[monthKey].losses++;
      } else {
        stats.totalDraws++;
        eventDraws++;
        stats.monthlyStats[monthKey].draws++;
      }

      // Track opponents by membership number
      const opponents = round.opponent_users && round.opponent_users.length > 0
        ? round.opponent_users
        : [{ membership_number: null, player_name: 'Unknown Opponent' }];

      for (const opp of opponents) {
        const oppId = opp.membership_number || opp.player_name || 'Unknown';
        if (!stats.opponents[oppId]) {
          stats.opponents[oppId] = { wins: 0, losses: 0, draws: 0, events: new Set(), latestName: '', latestDate: '' };
        }
        if (eventDate >= stats.opponents[oppId].latestDate) {
          stats.opponents[oppId].latestName = opp.player_name || oppId;
          stats.opponents[oppId].latestDate = eventDate;
        }
        stats.opponents[oppId].events.add(eventId);
        if (result === 'win') stats.opponents[oppId].wins++;
        else if (result === 'loss') stats.opponents[oppId].losses++;
        else stats.opponents[oppId].draws++;
      }
    }

    const totalPlayed = eventWins + eventLosses + eventDraws;

    stats.events.push({
      id: eventId || 'unknown',
      title: eventTitle,
      date: eventDate,
      wins: eventWins,
      losses: eventLosses,
      draws: eventDraws,
      rank: history.user?.rank,
      matchPoints: history.user?.match_point,
      totalRounds: totalPlayed,
      winRate: totalPlayed > 0 ? (eventWins / totalPlayed * 100) : 0,
    });
  }

  // Sort events by date ascending for trend computation
  stats.events.sort((a, b) => a.date.localeCompare(b.date));

  // Compute rolling win rate trend (over events, chronological)
  let cumWins = 0, cumLosses = 0, cumDraws = 0;
  stats.eventTrend = stats.events.map(evt => {
    cumWins += evt.wins;
    cumLosses += evt.losses;
    cumDraws += evt.draws;
    const total = cumWins + cumLosses + cumDraws;
    return {
      ...evt,
      cumulativeWinRate: total > 0 ? (cumWins / total * 100) : 0,
    };
  });

  // Compute streaks
  stats.streaks = computeStreaks(tournamentData);

  // Opponent list
  stats.opponentList = Object.entries(stats.opponents)
    .map(([id, data]) => ({
      id,
      name: data.latestName || id,
      wins: data.wins,
      losses: data.losses,
      draws: data.draws,
      totalMatches: data.wins + data.losses + data.draws,
      eventCount: data.events.size,
      winRate: data.wins / (data.wins + data.losses + data.draws) * 100
    }))
    .sort((a, b) => b.totalMatches - a.totalMatches);

  // Day-of-week performance
  stats.dayOfWeek = computeDayOfWeekStats(tournamentData);

  // Round position performance (early vs late rounds)
  stats.roundPosition = computeRoundPositionStats(tournamentData);

  // Recent form (last N matches)
  stats.recentForm = computeRecentForm(tournamentData);

  // Head-to-head timeline per opponent
  stats.h2hTimeline = computeH2HTimeline(tournamentData);

  // Reverse events for display (most recent first)
  stats.events.sort((a, b) => b.date.localeCompare(a.date));

  return stats;
}

function computeStreaks(tournamentData) {
  // Flatten all rounds chronologically
  const allResults = [];
  const sorted = [...tournamentData]
    .filter(d => d.history?.rounds?.length)
    .sort((a, b) => (a.event.start_datetime || '').localeCompare(b.event.start_datetime || ''));

  for (const { event, history } of sorted) {
    for (const round of history.rounds) {
      if (round.is_by_win) continue;
      allResults.push(getRoundResult(round));
    }
  }

  let currentStreak = { type: null, count: 0 };
  let longestWin = 0;
  let longestLoss = 0;

  for (const result of allResults) {
    if (result === currentStreak.type) {
      currentStreak.count++;
    } else {
      currentStreak = { type: result, count: 1 };
    }
    if (currentStreak.type === 'win') longestWin = Math.max(longestWin, currentStreak.count);
    if (currentStreak.type === 'loss') longestLoss = Math.max(longestLoss, currentStreak.count);
  }

  return {
    current: currentStreak,
    longestWin,
    longestLoss,
  };
}

function getRoundResult(round) {
  if (round.is_both_win) return 'win';
  if (round.is_both_lose) return 'loss';
  if (round.win_count > round.lose_count) return 'win';
  if (round.win_count < round.lose_count) return 'loss';
  return 'draw';
}

function getWinRate(wins, losses, draws) {
  const total = wins + losses + draws;
  if (total === 0) return '0.0';
  return (wins / total * 100).toFixed(1);
}

// Day-of-week performance stats
function computeDayOfWeekStats(tournamentData) {
  const days = {};
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  dayNames.forEach(d => { days[d] = { wins: 0, losses: 0, draws: 0, events: 0 }; });

  for (const { event, history } of tournamentData) {
    if (!history || !history.rounds || history.rounds.length === 0) continue;
    const dateStr = event.start_datetime || '';
    if (!dateStr) continue;

    const dayIndex = new Date(dateStr).getDay();
    const dayName = dayNames[dayIndex];
    days[dayName].events++;

    for (const round of history.rounds) {
      if (round.is_by_win) continue;
      const result = getRoundResult(round);
      if (result === 'win') days[dayName].wins++;
      else if (result === 'loss') days[dayName].losses++;
      else days[dayName].draws++;
    }
  }

  return days;
}

// Round position performance: early rounds vs late rounds
function computeRoundPositionStats(tournamentData) {
  const positions = {
    'Round 1': { wins: 0, losses: 0, draws: 0 },
    'Round 2': { wins: 0, losses: 0, draws: 0 },
    'Round 3': { wins: 0, losses: 0, draws: 0 },
    'Rounds 4+': { wins: 0, losses: 0, draws: 0 },
  };

  const sorted = [...tournamentData]
    .filter(d => d.history?.rounds?.length)
    .sort((a, b) => (a.event.start_datetime || '').localeCompare(b.event.start_datetime || ''));

  for (const { event, history } of sorted) {
    for (const round of history.rounds) {
      if (round.is_by_win) continue;
      const rn = round.round_no || 0;
      let key;
      if (rn === 1) key = 'Round 1';
      else if (rn === 2) key = 'Round 2';
      else if (rn === 3) key = 'Round 3';
      else key = 'Rounds 4+';

      const result = getRoundResult(round);
      if (result === 'win') positions[key].wins++;
      else if (result === 'loss') positions[key].losses++;
      else positions[key].draws++;
    }
  }

  return positions;
}

// Recent form: performance over last N matches
function computeRecentForm(tournamentData) {
  const allResults = [];
  const sorted = [...tournamentData]
    .filter(d => d.history?.rounds?.length)
    .sort((a, b) => (a.event.start_datetime || '').localeCompare(b.event.start_datetime || ''));

  for (const { event, history } of sorted) {
    for (const round of history.rounds) {
      if (round.is_by_win) continue;
      allResults.push(getRoundResult(round));
    }
  }

  function calcForm(n) {
    const slice = allResults.slice(-n);
    const wins = slice.filter(r => r === 'win').length;
    const losses = slice.filter(r => r === 'loss').length;
    const draws = slice.length - wins - losses;
    const total = slice.length;
    return { wins, losses, draws, total, winRate: total > 0 ? (wins / total * 100) : 0 };
  }

  const overallWinRate = allResults.length > 0
    ? (allResults.filter(r => r === 'win').length / allResults.length * 100)
    : 0;

  return {
    last5: calcForm(5),
    last10: calcForm(10),
    last20: calcForm(20),
    overall: overallWinRate,
    recentResults: allResults.slice(-20), // last 20 match results for visual display
  };
}

// Head-to-head timeline: for each opponent, get chronological match list
function computeH2HTimeline(tournamentData) {
  const timeline = {};
  const sorted = [...tournamentData]
    .filter(d => d.history?.rounds?.length)
    .sort((a, b) => (a.event.start_datetime || '').localeCompare(b.event.start_datetime || ''));

  for (const { event, history } of sorted) {
    const eventDate = event.start_datetime || '';
    const eventTitle = event.event_series_title || event.title || 'Unknown Event';

    for (const round of history.rounds) {
      if (round.is_by_win) continue;
      const result = getRoundResult(round);
      const opponents = round.opponent_users && round.opponent_users.length > 0
        ? round.opponent_users
        : [{ membership_number: null, player_name: 'Unknown Opponent' }];

      for (const opp of opponents) {
        const oppId = opp.membership_number || opp.player_name || 'Unknown';
        if (!timeline[oppId]) timeline[oppId] = [];
        timeline[oppId].push({
          date: eventDate,
          event: eventTitle,
          round: round.round_no,
          result,
        });
      }
    }
  }

  return timeline;
}

// Export all tournament data as CSV string
function exportToCSV(stats, tournamentData) {
  const rows = [['Date', 'Event', 'Round', 'Opponent', 'Opponent ID', 'Result', 'Win Count', 'Lose Count', 'Rank']];

  const sorted = [...tournamentData]
    .filter(d => d.history?.rounds?.length)
    .sort((a, b) => (a.event.start_datetime || '').localeCompare(b.event.start_datetime || ''));

  for (const { event, history } of sorted) {
    const eventDate = event.start_datetime || '';
    const eventTitle = event.event_series_title || event.title || 'Unknown Event';
    const rank = history.user?.rank || '';

    for (const round of history.rounds) {
      if (round.is_by_win) continue;
      const result = getRoundResult(round);
      const opponents = round.opponent_users && round.opponent_users.length > 0
        ? round.opponent_users
        : [{ membership_number: '', player_name: 'Unknown' }];

      for (const opp of opponents) {
        rows.push([
          eventDate.substring(0, 10),
          `"${(eventTitle || '').replace(/"/g, '""')}"`,
          round.round_no || '',
          `"${(opp.player_name || '').replace(/"/g, '""')}"`,
          opp.membership_number || '',
          result,
          round.win_count || 0,
          round.lose_count || 0,
          rank,
        ]);
      }
    }
  }

  return rows.map(r => r.join(',')).join('\n');
}
