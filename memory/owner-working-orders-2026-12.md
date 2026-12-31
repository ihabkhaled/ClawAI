# Owner working orders, 28 to 30 December 2026

How the owner wants the work done. Product and money decisions are in the
[requirements register](../docs/02-business-product/requirements-register.md), not here.
A newer order wins over an older one; do not delete the older one, mark it.

### Keep working, do not ask to continue (2026-12-30)

**What happened.** A reply ended by asking for a go-ahead and cost the owner a round trip.

**The durable lesson.** Ordered work is carried on until it is done.

**How to apply.** After a review or plan the owner asked for, start in the same turn unless told to wait. Ask only
about money, data loss or a real decision, and keep other work moving meanwhile.

### Every big task runs as parallel slices, never asked twice (2026-12-30)

**What happened.** The owner had to repeat the order many times.

**The durable lesson.** It is a standing rule, not a per-task request.

**How to apply.** [Rule 48, Parallel slices](../rules/48-lint-and-test-only-what-changed.md#parallel-slices). Replaces the
older "high effort" line. Haiku never runs QA still holds ([rule 64](../rules/64-subagent-model-selection.md)).

### Akinator runs on every change, and every sub-agent brief says so (2026-12-30)

**What happened.** Days of commits had no documentation; the rules existed but sub-agent briefs did not require them.

**The durable lesson.** A brief that does not ask for the knowledge delta will not get it.

**How to apply.** Each brief asks for the full pass, with docs in the same commit, and for the delta to be reported.
Web repository (watchdog included) and the coding agent repository.
[Rule 65](../rules/65-akinator-runs-on-every-change.md).

### Every new chat opens with the progress board (2026-12-30)

**What happened.** The owner had to ask for the board.

**The durable lesson.** The board is this project's way of communication.

**How to apply.** Draw it first, with `npm run progress:board`, unasked, and send an updated one every 2 minutes (1 to 2)
while work runs. [Rule 79](../rules/79-every-progress-answer-shows-the-board.md) items 9 and 10. The board lists real tasks
only, never process steps or deploys.

### The ClawAI agent writes the code, Claude drives and reviews (2026-12-29)

**What happened.** The owner wants to watch their own product do the work and find its faults.

**The durable lesson.** Work on the two repositories is handed to the ClawAI Coding Agent.

**How to apply.** One driver per ClawAI window; other sub-agents review, read-only. Follow each task until it is
committed, pushed and CI is green. Whether every later change followed this is not recorded.

### Credit the agent only for its own work (2026-12-29)

**How to apply.** A commit of work the ClawAI Coding Agent did ends with
`Co-Authored-By: ClawAI Coding Agent <374908242+clawai-coding-agent[bot]@users.noreply.github.com>`.
Never on work it did not do. History is not rewritten.

### Keep several agents busy (2026-12-29)

**How to apply.** At least 4 to 5 sub-agents, each with its own files and no git; refill a slot when one ends. Never
two on the same tree while a ship gate runs.
Widened 2026-12-30: [Parallel slices](../rules/48-lint-and-test-only-what-changed.md#parallel-slices).

### Ship each coding agent fix at once (2026-12-28)

**How to apply.** One fix, one commit, one version bump, then `npm run ship` in the extension repository.

### Watchdog first, other work parked (2026-12-28)

**How to apply.** That day only the security watchdog was active: prove whether each high or critical incident
succeeded, and block automatically with reasons. Orders of 29 and 30 December opened other work. Whether the items
parked on the 28th are still parked is _Unknown - ask the owner and record the answer._

### Test rounds run in parallel slices (2026-12-31)

**What happened.** The owner ordered testing and validation to be split across many sub-agents instead of run in one.

**The durable lesson.** Made VERY STRICT the same day: list and split the rounds, test everything, collect every bug, fix
them all at once, recheck locally, push once, smoke check production only. This replaces "each agent fixes its own
bugs as it finds them". In big testing or long work there is also no step-by-step commit or push to look like progress:
one push when the whole batch is satisfactory (a deploy takes about an hour).

**How to apply.** [Rule 48, Parallel test rounds](../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds) and
[the runbook](../skills/run-parallel-test-rounds.md).

### Say prices and limits are still being tuned (2026-12-30)

**What happened.** The owner ordered it on every pricing, Deep research, terms, refund and plan surface.

**The durable lesson.** A surface that states a price or a limit says it is not final until the owner ends the phase.

**How to apply.** Use the one notice component, never new wording; never call it a trial (the Free trial is a plan).
[ADR-342](../docs/13-adr/adr-342-one-admin-switch-shows-the-testing-phase-notice.md).
