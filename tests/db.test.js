// Run with: node --test (from the repo root)
const test = require('node:test');
const assert = require('node:assert/strict');
const { isRoundCensored, mergeHistory } = require('../db.js');

// ── Fixtures ──

function mkOpponent(player_name = 'Opp', membership_number = 'M1') {
  return { player_name, membership_number };
}

function mkCensoredOpponent() {
  return { player_name: 'Unknown Opponent', membership_number: null };
}

function mkRound(round_no, opponent_users) {
  return { round_no, opponent_users };
}

function mkHistory(rounds) {
  return { rounds };
}

// ── isRoundCensored ──
// A round is censored when every opponent lacks usable player data.

test('isRoundCensored returns true for null/undefined round', () => {
  assert.equal(isRoundCensored(null), true);
  assert.equal(isRoundCensored(undefined), true);
});

test('isRoundCensored returns true when opponent_users is missing or empty', () => {
  assert.equal(isRoundCensored({ round_no: 1 }), true);
  assert.equal(isRoundCensored({ round_no: 1, opponent_users: undefined }), true);
  assert.equal(isRoundCensored({ round_no: 1, opponent_users: [] }), true);
});

test('isRoundCensored returns true when every opponent lacks player name or id', () => {
  assert.equal(isRoundCensored(mkRound(1, [mkCensoredOpponent()])), true);
  assert.equal(
    isRoundCensored(mkRound(1, [mkCensoredOpponent(), mkCensoredOpponent()])),
    true
  );
  // missing membership_number
  assert.equal(isRoundCensored(mkRound(1, [mkOpponent('Opp', null)])), true);
  // missing player_name
  assert.equal(isRoundCensored(mkRound(1, [mkOpponent(null, 'M1')])), true);
  // 'Unknown Opponent' name counts as censored even with an id
  assert.equal(isRoundCensored(mkRound(1, [mkOpponent('Unknown Opponent', 'M1')])), true);
});

test('isRoundCensored returns false when at least one opponent has full data', () => {
  assert.equal(
    isRoundCensored(mkRound(1, [mkCensoredOpponent(), mkOpponent('Alice', 'A1')])),
    false
  );
  assert.equal(isRoundCensored(mkRound(1, [mkOpponent('Alice', 'A1')])), false);
});

// ── mergeHistory ──
// Round-by-round merge keyed by round_no.
// Preserves existing non-censored opponent data when the newly fetched round is censored.

test('mergeHistory returns existingHistory when newHistory is null or empty', () => {
  const existing = mkHistory([mkRound(1, [mkOpponent('Alice', 'A1')])]);
  assert.deepEqual(mergeHistory(existing, null), existing);
  assert.deepEqual(mergeHistory(existing, mkHistory([])), existing);
  assert.deepEqual(mergeHistory(existing, { rounds: [] }), existing);
});

test('mergeHistory returns newHistory when existingHistory is null or empty', () => {
  const newHist = mkHistory([mkRound(1, [mkOpponent('Alice', 'A1')])]);
  assert.deepEqual(mergeHistory(null, newHist), newHist);
  assert.deepEqual(mergeHistory({ rounds: [] }, newHist), newHist);
});

test('mergeHistory keeps existing opponent data when new round is censored', () => {
  const existing = mkHistory([mkRound(1, [mkOpponent('Alice', 'A1')])]);
  const merged = mergeHistory(existing, mkHistory([mkRound(1, [mkCensoredOpponent()])]));
  assert.deepEqual(merged.rounds[0].opponent_users, [
    { player_name: 'Alice', membership_number: 'A1' },
  ]);
});

test('mergeHistory uses new data when new round is not censored', () => {
  const existing = mkHistory([mkRound(1, [mkOpponent('Alice', 'A1')])]);
  const merged = mergeHistory(existing, mkHistory([mkRound(1, [mkOpponent('Bob', 'B2')])]));
  assert.deepEqual(merged.rounds[0].opponent_users, [
    { player_name: 'Bob', membership_number: 'B2' },
  ]);
});

test('mergeHistory does not restore from existing when both new and existing are censored', () => {
  const existing = mkHistory([mkRound(1, [mkCensoredOpponent()])]);
  const merged = mergeHistory(existing, mkHistory([mkRound(1, [mkCensoredOpponent()])]));
  assert.deepEqual(merged.rounds[0].opponent_users, [
    { player_name: 'Unknown Opponent', membership_number: null },
  ]);
});

test('mergeHistory merges round-by-round by round_no', () => {
  const existing = mkHistory([
    mkRound(1, [mkOpponent('Alice', 'A1')]),
    mkRound(2, [mkOpponent('Bob', 'B2')]),
  ]);
  const merged = mergeHistory(existing, mkHistory([
    mkRound(1, [mkCensoredOpponent()]),     // censored -> keep Alice
    mkRound(2, [mkOpponent('Carol', 'C3')]), // not censored -> use Carol
  ]));
  assert.deepEqual(merged.rounds[0].opponent_users, [
    { player_name: 'Alice', membership_number: 'A1' },
  ]);
  assert.deepEqual(merged.rounds[1].opponent_users, [
    { player_name: 'Carol', membership_number: 'C3' },
  ]);
});

test('mergeHistory preserves other new round fields while swapping opponent_users', () => {
  const existing = mkHistory([mkRound(1, [mkOpponent('Alice', 'A1')])]);
  const merged = mergeHistory(existing, mkHistory([mkRound(1, [mkCensoredOpponent()])]));
  assert.equal(merged.rounds[0].round_no, 1);
  assert.deepEqual(merged.rounds[0].opponent_users, [
    { player_name: 'Alice', membership_number: 'A1' },
  ]);
});