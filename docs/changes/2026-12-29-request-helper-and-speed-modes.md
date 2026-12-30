# A request helper for coding runs, and speed modes that are real

Date: 2026-12-29 (record written 2026-12-30). Asked by: the owner. Decisions:
[ADR-334](../13-adr/adr-334-a-coding-runs-first-turn-gets-request-notes.md),
[ADR-335](../13-adr/adr-335-speed-modes-rank-by-catalog-price-with-a-ceiling.md).
Commits: `616f76fe86`, `811184dc97`, `855f705bb2`, `7a20cdddcd`.

Before: a coding run sent the typed words straight to the strong model. Fast and Thorough always named one fixed
model each, whatever the plan.
After: on the first turn a small model restates the request and the run reads it as labelled data. Fast and Thorough
pick by published output price from the models the plan, exposure and health allow; Thorough has an admin price
ceiling. A model the user picked is never overridden.

Money: the platform pays for the helper call; the user is not charged.
Product: both are settings an admin can change; the helper is on by default.
Technical: see the two ADRs.
Tests: unit tests in the commits. No live or paid run of either is recorded.
