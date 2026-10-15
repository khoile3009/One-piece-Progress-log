# Improvement loop backlog

## Shipped
- 2026-08-20 — Event type filter (categories derived from organizer_type/series_type/title; dropdown + table badges + CSV column)
- 2026-08-20 — Deleted unreachable popup.html/popup.js (no default_popup in manifest); fixed stale README (popup mentions, permissions table listing activeTab/scripting not in manifest)
- 2026-08-20 — Win Rate by Event Type chart (drawCategoryChart, clickable bars, full-width panel)
- 2026-08-20 — Unit tests for stats.js (tests/stats.test.js, node --test, 18 tests; module.exports guard added to stats.js)
- 2026-08-20 — setupCanvas hardening: skip bitmap resize at zero layout size (a zero-size draw permanently collapsed aspect-derived canvas height); scale via setTransform for idempotency

## Rejected
- (none yet)

## Deferred
- Finish percentile (rank vs field size) — approved round 1, blocked on data check: does max_join_count mean capacity or attendance, and what does team_count hold? Needs console dump from user's IndexedDB.
- Venue breakdown (organizer_name) — proposed round 1, not selected
- Per-deck stats (deck_id) — proposed round 1, not selected; would need data verification + possibly another API endpoint for deck names
- Dedupe sync flow — proposed round 1, not selected; mostly moot after popup deletion
- API retry + error surfacing — proposed round 1, not selected
- Backup / restore of IndexedDB — proposed round 1, not selected

## Ideas
- Round-number performance (early vs late rounds fade)
- Online vs in-store split (online_flag)
