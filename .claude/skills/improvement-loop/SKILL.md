---
name: improvement-loop
description: Run one round of the approval-gated self-improvement loop for this project — audit the code and product, propose a ranked batch of improvements (product and engineering), get per-suggestion approval, implement only what's approved, verify, and record outcomes. Use whenever the user asks for an improvement round, project suggestions, "what should we build/fix next", a project health check, or invokes /improvement-loop — even if they don't say the word "loop".
---

# Improvement loop

One round = audit → propose → approve → implement → verify → record. The user
steers product direction; you do the research and the building. Never implement
a suggestion they haven't explicitly approved.

## 1. Audit

Ground every suggestion in evidence, not vibes:

- Read the backlog file (`.claude/improvement-backlog.md`) first. Never re-propose
  something marked rejected unless new evidence changes the picture (say so if it does).
- Look for: dead or duplicated code, missing tests around pure logic, swallowed
  errors, unused data the product already has (API fields, stored columns) that
  could power a feature, stale docs, and rough edges in flows the user actually uses.
- For data-dependent product ideas, verify the data exists and means what you
  think before proposing to build on it. If the data lives somewhere only the
  user can reach (e.g. extension IndexedDB), give them a paste-ready console
  snippet and wait for the result rather than guessing at field semantics.

## 2. Propose

Present a ranked batch (about 4–8 suggestions) covering both product and
engineering. For each: what it is, the evidence (file:line or data), why it
matters, and a rough effort estimate. Use AskUserQuestion with multiSelect so
the user can approve each suggestion independently in one pass; mark at most
one option per question as (Recommended). Genuine either-way decisions
(delete vs. revive, rewrite vs. patch) get their own single-select question.

## 3. Implement and verify

Build only what was approved. Verify like it ships: syntax-check what can be
checked, run tests if they exist, and exercise UI changes end-to-end (for this
project: serve the extension pages locally and drive them with mock data
covering the edge cases). Report what changed, why, and what could go wrong.

Respect the user's working agreement: never write commit messages or PR
descriptions for them, and scrub narration comments from the code before
handing it back.

## 4. Record and close the round

Update `.claude/improvement-backlog.md`: shipped items with date, rejected
items with the reason (so future rounds don't re-propose them), deferred items
with what unblocks them. Create the file on first use with sections
`## Shipped`, `## Rejected`, `## Deferred`, `## Ideas`.

End the round by offering the user a short quiz on what was built (edge cases,
design choices, what a reviewer would ask), and note 1–2 seeds for the next
round without elaborating on them.
