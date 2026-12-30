# 2026-12-30: Deep research sends customers no fee and no spending cap

Before: answers still carried the service margin and what a job may spend, plan cards and the marketing page said "up to
$X of research per job", the start form showed a platform cost estimate, and the cancel box spoke only of a job that had
not searched.

After: no customer answer or screen carries the margin, a per-job cap or a cost estimate. The budget picker opens on the
lowest budget instead of the plan's cap. The cancel box says, in 13 languages, that a job that has already searched is
still charged or counted and that a cancel is not compensated. Charges, refunds and job limits are unchanged.

Why: owner order (deep research task 0.7).
Decision: [ADR-311](../13-adr/adr-311-a-deep-research-is-bought-with-a-budget-and-stops-at-its-money-cap.md).

Deploy: only after the readers of the previous release run everywhere, including a rollback image.

Stale when: a later price rule decides to show a customer the most a job may cost.
