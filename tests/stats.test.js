// Run with: node --test (from the repo root)
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeStats, getEventCategory, getRoundResult, getWinRate, exportToCSV, computePlayerTags } = require('../stats.js');

// ── Fixtures ──

function mkRound(winCount, loseCount, opts = {}) {
  return {
    round_no: opts.round_no || 1,
    win_count: winCount,
    lose_count: loseCount,
    draw_count: 0,
    is_by_win: opts.is_by_win || false,
    is_both_win: opts.is_both_win || false,
    is_both_lose: opts.is_both_lose || false,
    opponent_users: [{ player_name: opts.opponent || 'Opp', membership_number: opts.oppId || 'M1' }],
  };
}

function mkRecord(eventOverrides = {}, rounds = [mkRound(2, 1)], rank = 1) {
  return {
    event: {
      id: 100,
      title: 'Store Tournament Event OP',
      event_series_title: 'Store Tournament Event OP',
      organizer_type: 1,
      series_type: 1,
      is_area_championship: false,
      start_datetime: '2025-06-06T19:00:00',
      game_title: 'ONE PIECE CARD GAME',
      ...eventOverrides,
    },
    history: { user: { rank: eventOverrides.rank ?? rank }, rounds },
  };
}

// ── getEventCategory ──

test('official organizer maps to Official / Premier', () => {
  assert.equal(getEventCategory({ organizer_type: 3, series_type: 2 }), 'Official / Premier');
});

test('organizer_type as string still maps to Official / Premier', () => {
  assert.equal(getEventCategory({ organizer_type: '3' }), 'Official / Premier');
});

test('area championship maps to Official / Premier regardless of organizer', () => {
  assert.equal(getEventCategory({ organizer_type: 1, is_area_championship: true }), 'Official / Premier');
});

test('premier store series maps to Store Premier', () => {
  assert.equal(getEventCategory({ organizer_type: 1, series_type: 2 }), 'Store Premier');
});

test('release keyword in series title maps to Release Event', () => {
  assert.equal(
    getEventCategory({ organizer_type: 1, series_type: 1, event_series_title: '[NA] OP-10 Release Event' }),
    'Release Event'
  );
});

test('release keyword in title only also counts', () => {
  assert.equal(
    getEventCategory({ organizer_type: 1, series_type: 1, title: 'OP-13 Pre-Release Party' }),
    'Release Event'
  );
});

test('official event with release in title stays Official / Premier', () => {
  assert.equal(
    getEventCategory({ organizer_type: 3, title: 'OP-10 Release Celebration Regionals' }),
    'Official / Premier'
  );
});

test('plain store event defaults to Store Tournament', () => {
  assert.equal(getEventCategory({ organizer_type: 1, series_type: 1, title: 'Weekly Locals' }), 'Store Tournament');
});

test('event with no category fields defaults to Store Tournament', () => {
  assert.equal(getEventCategory({}), 'Store Tournament');
});

// ── getRoundResult ──

test('round results by score', () => {
  assert.equal(getRoundResult(mkRound(2, 1)), 'win');
  assert.equal(getRoundResult(mkRound(0, 2)), 'loss');
  assert.equal(getRoundResult(mkRound(1, 1)), 'draw');
});

test('is_both_win / is_both_lose override score comparison', () => {
  assert.equal(getRoundResult({ is_both_win: true, win_count: 0, lose_count: 2 }), 'win');
  assert.equal(getRoundResult({ is_both_lose: true, win_count: 2, lose_count: 0 }), 'loss');
});

// ── getWinRate ──

test('win rate formatting', () => {
  assert.equal(getWinRate(2, 1, 1), '50.0');
  assert.equal(getWinRate(0, 0, 0), '0.0');
});

// ── computeStats ──

test('computeStats aggregates totals and attaches category', () => {
  const stats = computeStats([
    mkRecord({}, [mkRound(2, 1), mkRound(0, 2, { round_no: 2 })], 3),
    mkRecord({ id: 101, organizer_type: 3, title: 'Regionals', event_series_title: 'Regionals', start_datetime: '2025-07-01T09:00:00' }, [mkRound(2, 0)], 10),
  ]);

  assert.equal(stats.totalEvents, 2);
  assert.equal(stats.totalRounds, 3);
  assert.equal(stats.totalWins, 2);
  assert.equal(stats.totalLosses, 1);
  assert.equal(stats.totalDraws, 0);

  const categories = stats.events.map(e => e.category).sort();
  assert.deepEqual(categories, ['Official / Premier', 'Store Tournament']);
});

test('computeStats skips events with no rounds', () => {
  const stats = computeStats([
    mkRecord(),
    { event: { id: 999, title: 'No data event' }, history: null },
    { event: { id: 998, title: 'Empty rounds' }, history: { rounds: [] } },
  ]);
  assert.equal(stats.totalEvents, 1);
});

test('byes count separately and do not affect win totals', () => {
  const stats = computeStats([
    mkRecord({}, [mkRound(0, 0, { is_by_win: true }), mkRound(2, 0, { round_no: 2 })]),
  ]);
  assert.equal(stats.totalByes, 1);
  assert.equal(stats.totalRounds, 1);
  assert.equal(stats.totalWins, 1);
  assert.equal(stats.events[0].totalRounds, 1);
});

test('opponents aggregate across events by membership number', () => {
  const stats = computeStats([
    mkRecord({}, [mkRound(2, 0, { opponent: 'Alice', oppId: 'A1' })]),
    mkRecord({ id: 101, start_datetime: '2025-07-01T10:00:00' }, [mkRound(0, 2, { opponent: 'Alice', oppId: 'A1' })]),
  ]);
  assert.equal(stats.opponentList.length, 1);
  const alice = stats.opponentList[0];
  assert.equal(alice.wins, 1);
  assert.equal(alice.losses, 1);
  assert.equal(alice.eventCount, 2);
});

test('events are sorted most recent first for display', () => {
  const stats = computeStats([
    mkRecord({ id: 1, start_datetime: '2025-01-01T10:00:00' }),
    mkRecord({ id: 2, start_datetime: '2025-08-01T10:00:00' }),
  ]);
  assert.deepEqual(stats.events.map(e => e.id), [2, 1]);
});

// ── computePlayerTags ──

test('computePlayerTags returns empty array when no events', () => {
  const tags = computePlayerTags(
    { totalEvents: 0, totalRounds: 0, events: [], opponentList: [], monthlyStats: {} },
    [],
  );
  assert.deepEqual(tags, []);
});

// ── Champion tiers ──
// Thresholds: 1 (common), 3 (uncommon), 9 (rare), 27 (legendary)
// Plus % requirement: >=1%, >=3%, >=5%, >=10%

test('Champion: First Blood for 1 win with >=1% win rate', () => {
  const tournamentData = [mkRecord({ id: 1, rank: 1 }, [mkRound(2, 0)])];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "First Blood"));
  assert.equal(tags.find((t) => t.label === "First Blood").color, "#4a9eff"); // common = blue
});

test('Champion: Champion for 3 wins with >=3% win rate', () => {
  const tournamentData = [
    mkRecord({ id: 1, rank: 1 }, [mkRound(2, 0)]),
    mkRecord({ id: 2, rank: 1 }, [mkRound(2, 0)]),
    mkRecord({ id: 3, rank: 1 }, [mkRound(2, 0)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Champion"), `Expected Champion, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "Champion").color, "#4ecca3"); // uncommon = green
});

test('Champion: King of the Hill for 9 wins with >=5% win rate', () => {
  const tournamentData = Array.from({ length: 9 }, (_, i) =>
    mkRecord({ id: i + 1, rank: 1 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "King of the Hill"), `Expected King of the Hill, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "King of the Hill").color, "#f5c542"); // rare = yellow
});

test('Champion: Undisputed for 27 wins with >=10% win rate', () => {
  const tournamentData = Array.from({ length: 27 }, (_, i) =>
    mkRecord({ id: i + 1, rank: 1 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Undisputed"), `Expected Undisputed, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "Undisputed").color, "#a78bfa"); // legendary = purple
});

test('Champion: does not award tier if % requirement not met', () => {
  // 9 wins but only 200 total events = 4.5% < 5% → should not reach rare tier
  const tournamentData = [
    ...Array.from({ length: 9 }, (_, i) => mkRecord({ id: i + 1, rank: 1 }, [mkRound(2, 0)])),
    ...Array.from({ length: 191 }, (_, i) => mkRecord({ id: 10 + i, rank: 50 }, [mkRound(0, 2)])),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(!tags.some((t) => t.label === "King of the Hill"));
  // Should still get Champion (3 wins, >=3%)
  assert.ok(tags.some((t) => t.label === "Champion"));
});

// ── Podium Regular tiers ──
// Thresholds: 3 (common), 9 (uncommon), 27 (rare), 81 (legendary)
// Plus % requirement: >=5%, >=10%, >=15%, >=20%

test('Podium Regular: 3 top-3s with >=5% rate', () => {
  const tournamentData = [
    mkRecord({ id: 1, rank: 3 }, [mkRound(2, 0)]),
    mkRecord({ id: 2, rank: 2 }, [mkRound(2, 0)]),
    mkRecord({ id: 3, rank: 1 }, [mkRound(2, 0)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Podium Regular"), `Expected Podium Regular, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "Podium Regular").color, "#4a9eff");
});

test('Podium Regular: 9 top-3s with >=10% rate', () => {
  const tournamentData = Array.from({ length: 9 }, (_, i) =>
    mkRecord({ id: i + 1, rank: 3 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Podium Hunter"), `Expected Podium Hunter, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "Podium Hunter").color, "#4ecca3");
});

test('Podium Regular: 27 top-3s with >=15% rate', () => {
  const tournamentData = Array.from({ length: 27 }, (_, i) =>
    mkRecord({ id: i + 1, rank: 2 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Podium Machine"), `Expected Podium Machine, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "Podium Machine").color, "#f5c542");
});

test('Podium Regular: 81 top-3s with >=20% rate', () => {
  const tournamentData = Array.from({ length: 81 }, (_, i) =>
    mkRecord({ id: i + 1, rank: 2 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Always on Podium"), `Expected Always on Podium, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "Always on Podium").color, "#a78bfa");
});

// ── Undefeated Run tiers ──
// Thresholds: 1 (common), 3 (uncommon), 9 (rare), 27 (legendary)
// Plus % requirement: >=1%, >=3%, >=5%, >=10%

test('Undefeated Run: Clean Sheet for 1 event', () => {
  const tournamentData = [mkRecord({}, [mkRound(2, 0), mkRound(2, 0), mkRound(2, 0)])];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Clean Sheet"));
});

test('Undefeated Run: Undefeated Run for 3 events', () => {
  const tournamentData = Array.from({ length: 3 }, () =>
    mkRecord({}, [mkRound(2, 0), mkRound(2, 0), mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Undefeated Run"));
});

test('Undefeated Run: Impervious for 9 events', () => {
  const tournamentData = Array.from({ length: 9 }, () =>
    mkRecord({}, [mkRound(2, 0), mkRound(2, 0), mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Impervious"));
});

test('Undefeated Run: Untouchable for 27 events', () => {
  const tournamentData = Array.from({ length: 27 }, () =>
    mkRecord({}, [mkRound(2, 0), mkRound(2, 0), mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Untouchable"));
});

// ── Loss Merchant tiers ──
// Thresholds: 3 losses (common), 2 losses (uncommon), 1 loss (rare)
// Plus % requirement: >=3 events AND >=40% of total events

test('Loss Merchant: no tag with <3 qualifying events', () => {
  const tournamentData = [
    mkRecord({ id: 1 }, [mkRound(2, 1), mkRound(1, 2)]), // 1W-1L
    mkRecord({ id: 2 }, [mkRound(2, 1), mkRound(1, 2)]), // 1W-1L
  ];
  assert.ok(!computePlayerTags(computeStats(tournamentData), tournamentData).some((t) => t.label.includes("Merchant")));
});

test('Loss Merchant: 1-Loss Merchant for 3 events with exactly 1 loss', () => {
  const tournamentData = [
    mkRecord({ id: 1 }, [mkRound(2, 0), mkRound(1, 2), mkRound(2, 0)]), // 2W-1L
    mkRecord({ id: 2 }, [mkRound(2, 0), mkRound(1, 2), mkRound(2, 0)]), // 2W-1L
    mkRecord({ id: 3 }, [mkRound(2, 0), mkRound(1, 2), mkRound(2, 0)]), // 2W-1L
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const merchant = tags.find((t) => t.label.includes("Merchant"));
  assert.ok(merchant);
  assert.equal(merchant.label, "1-Loss Merchant");
  assert.equal(merchant.color, "#f5c542"); // rare
});

test('Loss Merchant: 2-Loss Merchant for 3 events with exactly 2 losses', () => {
  const tournamentData = [];
  for (let i = 0; i < 3; i++) {
    tournamentData.push(mkRecord({ id: i + 1 }, [
      mkRound(2, 0), // win
      mkRound(0, 2), // loss
      mkRound(0, 2), // loss
    ]));
  }
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const merchant = tags.find((t) => t.label.includes("Merchant"));
  assert.ok(merchant);
  assert.equal(merchant.label, "2-Loss Merchant");
  assert.equal(merchant.color, "#4ecca3"); // uncommon
});

test('Loss Merchant: 3-Loss Merchant for 3 events with exactly 3 losses', () => {
  const tournamentData = [];
  for (let i = 0; i < 3; i++) {
    tournamentData.push(mkRecord({ id: i + 1 }, [
      mkRound(2, 0), // win
      mkRound(0, 2), // loss
      mkRound(0, 2), // loss
      mkRound(0, 2), // loss
    ]));
  }
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const merchant = tags.find((t) => t.label.includes("Merchant"));
  assert.ok(merchant);
  assert.equal(merchant.label, "3-Loss Merchant");
  assert.equal(merchant.color, "#4a9eff"); // common
});

test('Loss Merchant: only best tier emitted', () => {
  // 3 one-loss AND 3 two-loss events → should get 1-Loss Merchant (best tier)
  const tournamentData = [
    // 3 one-loss events (2W-1L each)
    mkRecord({ id: 1 }, [mkRound(2, 0), mkRound(1, 2), mkRound(2, 0)]),
    mkRecord({ id: 2 }, [mkRound(2, 0), mkRound(1, 2), mkRound(2, 0)]),
    mkRecord({ id: 3 }, [mkRound(2, 0), mkRound(1, 2), mkRound(2, 0)]),
    // 3 two-loss events (1W-2L each)
    mkRecord({ id: 4 }, [mkRound(2, 0), mkRound(0, 2), mkRound(0, 2)]),
    mkRecord({ id: 5 }, [mkRound(2, 0), mkRound(0, 2), mkRound(0, 2)]),
    mkRecord({ id: 6 }, [mkRound(2, 0), mkRound(0, 2), mkRound(0, 2)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const merchant = tags.find((t) => t.label.includes("Merchant"));
  assert.ok(merchant);
  assert.equal(merchant.label, "1-Loss Merchant"); // best tier wins
});

// ── Win Streak (all-time) tiers ──
// Thresholds: 3 (common), 5 (uncommon), 7 (rare), 10 (legendary)

test('Win Streak: Career Best for 3-game streak', () => {
  const tournamentData = [mkRecord({}, [mkRound(2, 0), mkRound(2, 0), mkRound(2, 0)])];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Career Best");
  assert.ok(streak);
  assert.equal(streak.color, "#4a9eff");
  assert.equal(streak.desc, "Career best: 3-game win streak");
});

test('Win Streak: Peak Performance for 7-game streak', () => {
  const tournamentData = [mkRecord({}, [
    mkRound(2, 0), mkRound(2, 0), mkRound(2, 0),
    mkRound(2, 0), mkRound(2, 0), mkRound(2, 0),
    mkRound(2, 0),
  ])];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Peak Performance");
  assert.ok(streak);
  assert.equal(streak.color, "#f5c542");
  assert.equal(streak.desc, "Career best: 7-game win streak");
});

test('Win Streak: All-Time Great for 10-game streak', () => {
  const tournamentData = [mkRecord({}, Array.from({ length: 10 }, () => mkRound(2, 0)))];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "All-Time Great");
  assert.ok(streak);
  assert.equal(streak.color, "#a78bfa");
  assert.equal(streak.desc, "Career best: 10-game win streak");
});

// ── Loss Streak (all-time) tiers ──
// Thresholds: 3 (common), 5 (uncommon), 7 (rare), 10 (legendary)

test('Loss Streak: Career Worst for 3-game streak', () => {
  const tournamentData = [mkRecord({}, [mkRound(0, 2), mkRound(0, 2), mkRound(0, 2)])];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Career Worst");
  assert.ok(streak);
  assert.equal(streak.color, "#4a9eff");
  assert.equal(streak.desc, "Career worst: 3-game loss streak");
});

test('Loss Streak: Rock Bottom for 7-game streak', () => {
  const tournamentData = [mkRecord({}, Array.from({ length: 7 }, () => mkRound(0, 2)))];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Rock Bottom");
  assert.ok(streak);
  assert.equal(streak.color, "#f5c542");
});

// ── Recent Win Streak (last 20) tiers ──
// Uses currentRun (streak at end of last 20), not longestRun

test('Recent Win Streak: Getting Warmed Up for 3 current wins', () => {
  const rounds = [];
  for (let i = 0; i < 17; i++) rounds.push(mkRound(0, 2)); // losses
  rounds.push(mkRound(2, 0)); // win
  rounds.push(mkRound(2, 0)); // win
  rounds.push(mkRound(2, 0)); // win
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Getting Warmed Up");
  assert.ok(streak);
  assert.equal(streak.color, "#4a9eff"); // common = blue
  assert.equal(streak.desc, "Last 20: 3-game win streak");
});

test('Recent Win Streak: Unstoppable for 10 current wins', () => {
  const rounds = [];
  for (let i = 0; i < 10; i++) rounds.push(mkRound(2, 0));
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Unstoppable");
  assert.ok(streak);
  assert.equal(streak.color, "#a78bfa"); // legendary = purple
});

test('Recent Win Streak uses current streak not longest anywhere', () => {
  // 5 wins in middle, 3 wins at end → currentRun = 3 → Getting Warmed Up
  const rounds = [];
  for (let i = 0; i < 5; i++) rounds.push(mkRound(0, 2)); // losses
  for (let i = 0; i < 5; i++) rounds.push(mkRound(2, 0)); // wins (middle streak)
  for (let i = 0; i < 8; i++) rounds.push(mkRound(0, 2)); // losses
  for (let i = 0; i < 3; i++) rounds.push(mkRound(2, 0)); // wins at end
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Getting Warmed Up");
  assert.ok(streak, 'Should get Getting Warmed Up (3 current wins), not On a Roll (5 longest wins)');
  assert.equal(streak.desc, "Last 20: 3-game win streak");
});

// ── Recent Loss Streak (last 20) tiers ──
// Uses currentRun (streak at end of last 20), not longestRun

test('Recent Loss Streak: Cold Streak for 5 current losses', () => {
  const rounds = [];
  for (let i = 0; i < 15; i++) rounds.push(mkRound(2, 0)); // wins
  for (let i = 0; i < 5; i++) rounds.push(mkRound(0, 2)); // losses
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Cold Streak");
  assert.ok(streak);
  assert.equal(streak.color, "#4ecca3"); // uncommon = green
  assert.equal(streak.desc, "Last 20: 5-game loss streak");
});

test('Recent Loss Streak uses current streak not longest anywhere', () => {
  // 7 losses in middle, 3 losses at end → currentRun = 3 → Rough Patch
  const rounds = [];
  for (let i = 0; i < 5; i++) rounds.push(mkRound(2, 0)); // wins
  for (let i = 0; i < 7; i++) rounds.push(mkRound(0, 2)); // losses (middle streak)
  for (let i = 0; i < 5; i++) rounds.push(mkRound(2, 0)); // wins
  for (let i = 0; i < 3; i++) rounds.push(mkRound(0, 2)); // losses at end
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Rough Patch");
  assert.ok(streak, 'Should get Rough Patch (3 current losses), not Rock Bottom (7 longest losses)');
  assert.equal(streak.desc, "Last 20: 3-game loss streak");
});

// ── Tournament Veteran tiers ──
// Thresholds: 20 (common), 50 (uncommon), 100 (rare), 200 (legendary)

test('Tournament Veteran: Regular for 20 events', () => {
  const tournamentData = Array.from({ length: 20 }, (_, i) =>
    mkRecord({ id: i + 1 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const vet = tags.find((t) => t.label === "Regular");
  assert.ok(vet);
  assert.equal(vet.color, "#4a9eff");
});

test('Tournament Veteran: Veteran for 50 events', () => {
  const tournamentData = Array.from({ length: 50 }, (_, i) =>
    mkRecord({ id: i + 1 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const vet = tags.find((t) => t.label === "Veteran");
  assert.ok(vet);
  assert.equal(vet.color, "#4ecca3");
});

test('Tournament Veteran: Legend for 100 events', () => {
  const tournamentData = Array.from({ length: 100 }, (_, i) =>
    mkRecord({ id: i + 1 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const vet = tags.find((t) => t.label === "Legend");
  assert.ok(vet);
  assert.equal(vet.color, "#f5c542");
});

test('Tournament Veteran: Immortal for 200 events', () => {
  const tournamentData = Array.from({ length: 200 }, (_, i) =>
    mkRecord({ id: i + 1 }, [mkRound(2, 0)]),
  );
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const vet = tags.find((t) => t.label === "Immortal");
  assert.ok(vet);
  assert.equal(vet.color, "#a78bfa");
});

// ── Road Warrior tiers ──
// Thresholds: 4/mo (common), 8/mo (uncommon), 12/mo (rare), 16/mo (legendary)

test('Road Warrior: Regular Traveler for >=4 events/month', () => {
  const tournamentData = [
    mkRecord({}, [mkRound(2, 0)]),
    mkRecord({ id: 2 }, [mkRound(2, 0)]),
    mkRecord({ id: 3 }, [mkRound(2, 0)]),
    mkRecord({ id: 4 }, [mkRound(2, 0)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const traveler = tags.find((t) => t.label === "Regular Traveler");
  assert.ok(traveler, 'Should get Regular Traveler for 4 events in 1 month');
  assert.equal(traveler.color, "#4a9eff");
});

// ── Hermit tiers (mutually exclusive with Road Warrior) ──
// Thresholds: <3/mo (common), <2/mo (uncommon), <1/mo (rare), <0.5/mo (legendary)

test('Hermit: Casual for <3 events/month', () => {
  // 2 events in 1 month = avg 2 → Casual (level 1, since avg < 3 but not < 2)
  const tournamentData = [
    mkRecord({}, [mkRound(2, 0)]),
    mkRecord({ id: 2 }, [mkRound(2, 0)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const casual = tags.find((t) => t.label === "Casual");
  assert.ok(casual, `Should get Casual for 2 events/month (avg=2), got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(casual.color, "#4a9eff");
});

test('Hermit: does not co-occur with Road Warrior', () => {
  // Can't be both <3/mo and >=4/mo
  const tournamentData = [
    mkRecord({}, [mkRound(2, 0)]),
    mkRecord({ id: 2 }, [mkRound(2, 0)]),
    mkRecord({ id: 3 }, [mkRound(2, 0)]),
    mkRecord({ id: 4 }, [mkRound(2, 0)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const labels = tags.map(t => t.label);
  assert.ok(!(labels.includes("Regular Traveler") && labels.includes("Casual")),
    'Road Warrior and Hermit should be mutually exclusive');
});

// ── Rival tags (exclude "Unknown" opponents) ──
// Rival Slayer: top rival, win rate > 66%
// Rival's Prey: top rival, win rate 1-32%
// Rivalry: top rival, win rate 33-66%

test('Rival tags exclude Unknown Opponent entries', () => {
  const rounds = [];
  for (let i = 0; i < 5; i++) {
    rounds.push(mkRound(2, 0, { opponent: 'Unknown Opponent', oppId: null }));
  }
  const tournamentData = [
    mkRecord({ id: 1 }, rounds),
    mkRecord({ id: 2 }, rounds),
    mkRecord({ id: 3 }, rounds),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);

  const rivalryTags = tags.filter(
    (t) => t.label === 'Rivalry' || t.label === 'Rival Slayer' || t.label === "Rival's Prey" || t.label === 'Nemesis',
  );
  assert.equal(rivalryTags.length, 0, 'No rivalry tags should fire for unknown opponents');
});

test('Rivalry: evenly matched vs known rival', () => {
  const rounds = [];
  for (let i = 0; i < 4; i++) rounds.push(mkRound(2, 0, { opponent: 'Known Rival', oppId: 'R1' }));
  for (let i = 0; i < 6; i++) rounds.push(mkRound(0, 2, { opponent: 'Known Rival', oppId: 'R1' }));
  const tournamentData = [mkRecord({ id: 1 }, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);

  const rivalryTag = tags.find((t) => t.label === 'Rivalry');
  assert.ok(rivalryTag, 'Rivalry tag should fire for known opponent');
  assert.ok(!rivalryTag.desc.includes('Unknown'), `desc should not contain Unknown: ${rivalryTag.desc}`);
});

test('Rival Slayer: win rate > 66% vs rival', () => {
  const tournamentData = [];
  for (let i = 0; i < 5; i++) {
    tournamentData.push(mkRecord({ id: i + 1 }, [mkRound(2, 0), mkRound(2, 0)])); // 2W per event vs same opp
  }
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Rival Slayer"), `Should get Rival Slayer for >66% win rate, got: ${tags.map(t => t.label).join(', ')}`);
});

test("Rival's Prey: win rate 1-32% vs rival", () => {
  // 5 events vs same rival: 1 win, 4 losses = 20% win rate
  const tournamentData = [];
  for (let i = 0; i < 4; i++) {
    tournamentData.push(mkRecord({ id: i + 1 }, [mkRound(0, 2)])); // 0W-1L per event
  }
  tournamentData.push(mkRecord({ id: 5 }, [mkRound(2, 0)])); // 1W-0L
  // Total: 1 win, 5 losses = 16.7% → Rival's Prey
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Rival's Prey"), `Should get Rival's Prey for 1-32% win rate, got: ${tags.map(t => t.label).join(', ')}`);
});

test('Nemesis: 0% win rate vs rival (never won)', () => {
  const tournamentData = [];
  for (let i = 0; i < 5; i++) {
    tournamentData.push(mkRecord({ id: i + 1 }, [mkRound(0, 2)])); // 0W-1L per event
  }
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Nemesis"), `Should get Nemesis for 0% win rate, got: ${tags.map(t => t.label).join(', ')}`);
  assert.equal(tags.find((t) => t.label === "Nemesis").color, "#e94560"); // epic = red
});

// ── Slow Starter / Fast Starter ──
// Slow Starter: >=3 events, >=40% R1 losses
// Fast Starter: >=3 events, >=60% R1 wins

test('Slow Starter: >=3 events, >=40% R1 losses', () => {
  const tournamentData = [
    mkRecord({}, [mkRound(0, 2), mkRound(2, 0), mkRound(2, 0)]),
    mkRecord({ id: 2 }, [mkRound(0, 2), mkRound(2, 0), mkRound(2, 0)]),
    mkRecord({ id: 3 }, [mkRound(2, 0), mkRound(2, 0), mkRound(2, 0)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Slow Starter"));
});

test('Fast Starter: >=3 events, >=60% R1 wins', () => {
  const tournamentData = [
    mkRecord({}, [mkRound(2, 0), mkRound(0, 2), mkRound(0, 2)]),
    mkRecord({ id: 2 }, [mkRound(2, 0), mkRound(0, 2), mkRound(0, 2)]),
    mkRecord({ id: 3 }, [mkRound(0, 2), mkRound(2, 0), mkRound(2, 0)]),
  ];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Fast Starter"));
});

// ── Hot Streak / Tilting (last 20) ──
// Hot Streak: >=60% (rare), >=80% (legendary)
// Tilting: <=40% (rare), <=20% (legendary)

test('Hot Streak: >=60% win rate in last 20', () => {
  const rounds = [];
  for (let i = 0; i < 13; i++) rounds.push(mkRound(2, 0)); // 13 wins
  for (let i = 0; i < 7; i++) rounds.push(mkRound(0, 2)); // 7 losses
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  console.log('DEBUG Hot Streak: last20.winRate =', stats.recentForm.last20.winRate, 'last20 =', JSON.stringify(stats.recentForm.last20));
  const tags = computePlayerTags(stats, tournamentData);
  console.log('DEBUG Hot Streak: tags =', tags.map(t => t.label));
  assert.ok(tags.some((t) => t.label === "Hot Streak"), `Expected Hot Streak, got: ${tags.map(t => t.label).join(', ')}`);
});

test('Hot Streak: does not trigger below 60%', () => {
  const rounds = [];
  for (let i = 0; i < 20; i++) rounds.push(mkRound(1, 2)); // 6W-14L = 30%
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(!tags.some((t) => t.label === "Hot Streak"));
});

test('Hot Streak: God Mode for >=80% win rate in last 20', () => {
  const rounds = [];
  for (let i = 0; i < 20; i++) rounds.push(mkRound(2, 0)); // 20W-0L = 100%
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "God Mode"), `Expected God Mode, got: ${tags.map(t => t.label).join(', ')}`);
});

test('Tilting: <=40% win rate in last 20', () => {
  const rounds = [];
  for (let i = 0; i < 8; i++) rounds.push(mkRound(2, 0)); // 8 wins
  for (let i = 0; i < 12; i++) rounds.push(mkRound(0, 2)); // 12 losses
  // 8W-12L = 40% win rate
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Tilting"), `Expected Tilting, got: ${tags.map(t => t.label).join(', ')}`);
});

test('Tilting: does not trigger above 40%', () => {
  const rounds = [];
  for (let i = 0; i < 20; i++) rounds.push(mkRound(2, 1)); // 13W-7L = 65%
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(!tags.some((t) => t.label === "Tilting"));
});

test('Tilting: The Yips for <=20% win rate in last 20', () => {
  const rounds = [];
  for (let i = 0; i < 4; i++) rounds.push(mkRound(2, 0)); // 4 wins
  for (let i = 0; i < 16; i++) rounds.push(mkRound(0, 2)); // 16 losses
  // 4W-16L = 20% win rate
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "The Yips"), `Expected The Yips, got: ${tags.map(t => t.label).join(', ')}`);
});

// ── Unbeaten Run (last 20) ──

test('Unbeaten Run: last 20 matches 0 losses', () => {
  const rounds = [];
  for (let i = 0; i < 20; i++) rounds.push(mkRound(2, 0));
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Unbeaten Run"));
});

test('Unbeaten Run does not trigger with any loss', () => {
  const rounds = [];
  for (let i = 0; i < 19; i++) rounds.push(mkRound(2, 0));
  rounds.push(mkRound(1, 2)); // one loss
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(!tags.some((t) => t.label === "Unbeaten Run"));
});

// ── Dominator / Iron Will ──

test('Dominator: >=65% win rate and 20+ rounds', () => {
  const rounds19 = [];
  for (let i = 0; i < 19; i++) rounds19.push(mkRound(2, 1));
  assert.ok(!computePlayerTags(computeStats([mkRecord({}, rounds19)]), [mkRecord({}, rounds19)]).some((t) => t.label === "Dominator"));

  const rounds20 = [];
  for (let i = 0; i < 20; i++) rounds20.push(mkRound(2, 1));
  assert.ok(computePlayerTags(computeStats([mkRecord({}, rounds20)]), [mkRecord({}, rounds20)]).some((t) => t.label === "Dominator"));
});

test('Iron Will: <=2 longest loss streak over 30+ rounds', () => {
  const rounds = [];
  for (let i = 0; i < 30; i++) rounds.push(mkRound(2, 1));
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Iron Will"));
});

test('Iron Will does not trigger with long loss streak', () => {
  const rounds = [];
  for (let i = 0; i < 25; i++) rounds.push(mkRound(2, 0));
  for (let i = 0; i < 5; i++) rounds.push(mkRound(0, 2));
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(!tags.some((t) => t.label === "Iron Will"));
});

// ── Rising Star / Slumping ──

test('Rising Star: last 10 WR >=15 pts above career', () => {
  // Career: 50% WR (first 10 = draws), Last 10: 100% WR → diff = 50 → Rising Star
  // recentResults takes LAST 20 elements, so wins must be at the END
  const rounds = [];
  for (let i = 0; i < 10; i++) rounds.push(mkRound(1, 1)); // first 10: draws (50% overall)
  for (let i = 0; i < 10; i++) rounds.push(mkRound(2, 0)); // last 10: wins (100%)
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Rising Star"), `Expected Rising Star, got: ${tags.map(t => t.label).join(', ')}`);
});

test('Slumping: last 10 WR >=15 pts below career', () => {
  // Career: 100% WR (first 10 = wins), Last 10: 0% WR → diff = -50 → Slumping
  // recentResults takes LAST 20 elements, so losses must be at the END
  const rounds = [];
  for (let i = 0; i < 10; i++) rounds.push(mkRound(2, 0)); // first 10: wins (100% overall)
  for (let i = 0; i < 10; i++) rounds.push(mkRound(1, 1)); // last 10: draws (0%)
  const tournamentData = [mkRecord({}, rounds)];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  assert.ok(tags.some((t) => t.label === "Slumping"), `Expected Slumping, got: ${tags.map(t => t.label).join(', ')}`);
});

// ── tiered tag desc does not show "undefined" ──

test('tiered tag desc does not show "undefined"', () => {
  const tournamentData = [mkRecord({}, [mkRound(2, 0), mkRound(2, 0), mkRound(2, 0)])];
  const stats = computeStats(tournamentData);
  const tags = computePlayerTags(stats, tournamentData);
  const streak = tags.find((t) => t.label === "Career Best");
  assert.ok(streak);
  assert.ok(!streak.desc.includes("undefined"), `desc should not contain undefined: ${streak.desc}`);

  const lossStats = computeStats([
    mkRecord({ id: 1 }, [mkRound(0, 3), mkRound(0, 3), mkRound(2, 1)]),
    mkRecord({ id: 2 }, [mkRound(0, 3), mkRound(0, 3), mkRound(2, 1)]),
    mkRecord({ id: 3 }, [mkRound(0, 3), mkRound(0, 3), mkRound(2, 1)]),
  ]);
  const lossTags = computePlayerTags(lossStats, []);
  const merchant = lossTags.find((t) => t.label.includes("Merchant"));
  assert.ok(merchant);
  assert.ok(!merchant.desc.includes("undefined"), `desc should not contain undefined: ${merchant.desc}`);
});

// ── exportToCSV ──

test('CSV includes event type column and escapes quotes', () => {
  const record = mkRecord({ title: 'The "Big" One', event_series_title: 'The "Big" One' });
  const csv = exportToCSV(computeStats([record]), [record]);
  const [header, firstRow] = csv.split('\n');
  assert.equal(header, 'Date,Event,Event Type,Round,Opponent,Opponent ID,Result,Win Count,Lose Count,Rank');
  assert.ok(firstRow.includes('"The ""Big"" One"'));
  assert.ok(firstRow.includes('Store Tournament'));
});