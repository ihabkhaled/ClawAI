# Skill — run test rounds in parallel

Use it whenever testing or validating anything bigger than a few checks, without being asked. General slicing: [run-parallel-slices.md](run-parallel-slices.md). The order:
[rules/48, Parallel test rounds](../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds). This is the how.

## Steps

1. **List the rounds**: what is tried, the expected result, the area. Put each in one slice only.
2. **Cut slices** of about 5 to 10 rounds, one area each. 100 rounds is about 10 to 20 agents.
3. **Pick each model**: read-and-compare = cheapest capable; runs QA or writes tests or fixes = mid or main model
   ([rules/64](../rules/64-subagent-model-selection.md) item 7).
4. **Brief each agent**: its rounds, the files it owns, mock first and no paid calls, no git, no heavy run while a commit
   or push is running, the shared local stack it may use (it never starts its own), its report file.
5. **Launch them together**, in one message. When one ends, check its evidence and start the next slice.
6. **An agent that writes code fixes its own bugs** and reruns the failed rounds. A read agent only reports.
7. **Merge** (orchestrator only): read every report, count passed, failed and skipped (SKIPPED is never PASS), integrate
   the fixes, then commit.

## Report file, one per agent

Under a git-ignored scratch folder, never a repo doc: model, rounds run, result and evidence for each, bugs found, bugs
fixed and retested, what was skipped and why. The orchestrator copies what matters into the QA evidence record
([rules/60](../rules/60-qa-evidence-is-mandatory-and-machine-checked.md)).

## Traps

- Two agents on one account or one data set break each other's rounds: give each its own data.
- The single agent window has one mouse and keyboard: one agent drives it at a time.
