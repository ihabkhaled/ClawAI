# Deep research: fair queue, waits that cost no results, partial failures

Date: 2026-12-30. Evidence: [QA record](../qa-evidence/2026-12-30-deep-research-queue-and-partial-failures.md).
Decision: [ADR-341](../13-adr/adr-341-deep-research-jobs-run-first-come-first-served-and-never-pay-for-each-others-wait.md).

Before: paid plans jumped the queue; a page or search still waiting behind another job's reads could be counted as
failed; one broken engine row dropped every row's results for that query; the same text at two addresses got two
citation numbers.
After: jobs run in the order they were accepted; a wait costs time, never results; a broken engine row is left out and
the rest are kept; identical text is cited once.
Settings removed: the paid-first queue settings (see ADR-341). No price, cap or default limit changed.
Not proven: not run on a live stack or a deployed build; no model or paid search was called.
