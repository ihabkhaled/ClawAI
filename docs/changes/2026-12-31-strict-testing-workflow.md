# Testing is test all, then fix all, then one push

Date: 2026-12-31 (owner order, VERY STRICT).

**Before.** Rounds ran in slices of 5 to 10 on up to 40 agents, and an agent fixed its own bugs as it found them.

**After.** Rounds are planned and split across 8 to 10 agents, everything is tested before any fix, all bugs go to fixer
sub-agents at once, the whole feature is rechecked locally, one push carries the batch and production gets a smoke check
only. Canonical text:
[rules/48, Parallel test rounds](../../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds).

Big testing or long work is not committed or pushed step by step: a deploy takes about an hour, so one push goes out when
the whole batch is satisfactory. This overrides "push finished work at once" (rules/77) for such work.

**Why.** Fixing and pushing at the first bug cost repeated deployments and left cases untested.

**Limits unchanged.** Haiku never runs QA, no pentest on production, no paid credit on tests.
