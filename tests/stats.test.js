// Run with: node --test (from the repo root)
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeStats, getEventCategory, getRoundResult, getWinRate, exportToCSV } = require('../stats.js');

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
    history: { user: { rank }, rounds },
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

// ── exportToCSV ──

test('CSV includes event type column and escapes quotes', () => {
  const record = mkRecord({ title: 'The "Big" One', event_series_title: 'The "Big" One' });
  const csv = exportToCSV(computeStats([record]), [record]);
  const [header, firstRow] = csv.split('\n');
  assert.equal(header, 'Date,Event,Event Type,Round,Opponent,Opponent ID,Result,Win Count,Lose Count,Rank');
  assert.ok(firstRow.includes('"The ""Big"" One"'));
  assert.ok(firstRow.includes('Store Tournament'));
});
