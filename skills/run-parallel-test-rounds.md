# Skill — run test rounds in parallel

Use it whenever testing or validating anything bigger than a few checks, without being asked. General slicing: [run-parallel-slices.md](run-parallel-slices.md). The order:
[rules/48, Parallel test rounds](../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds). This is the how.

## Steps

The order itself (VERY STRICT) is in rule 48; these are the moves.

1. **List the rounds**: what is tried, the expected result, the area. Put each in one slice only.
2. **Cut slices** of at most about 10 rounds, one area each, for 8 to 10 agents (50 rounds = 5 agents x 10).
3. **Pick each model** ([rules/64](../rules/64-subagent-model-selection.md) item 7): Haiku never runs QA.
4. **Brief each agent**: its rounds, mock first and no paid calls, no git, no code fixes, no heavy run while a commit or
   push is running, the shared local stack it may use (it never starts its own), its report file. A bug is written down
   and testing goes on; a blocked case is set aside with its reason.
5. **Launch them together**, in one message. While they run, report cases done/total and bugs found.
6. **Collect** (orchestrator): when every slice has ended, one bug list (UI, UX, front end, back end), duplicates merged.
7. **Fix all at once**: hand the whole list to fixer sub-agents, one owner per file. Fixers retest their own bugs; the
   blocked cases are rerun.
8. **Smoke test and recheck the whole feature locally.** Count passed, failed, blocked and skipped (SKIPPED is never PASS).
9. **Commit and push once**, only when satisfied with the whole batch, never step by step (a deploy takes about an
   hour). While it deploys, keep testing locally.
10. **Quick production smoke check** after the deploy, nothing more, and never a pentest there.

## Report file, one per agent

Under a git-ignored scratch folder, never a repo doc: model, rounds run (done/total), result and evidence for each, bugs
found (a fixer adds what it fixed and retested), what was blocked or skipped and why. The orchestrator copies what matters into the QA evidence record
([rules/60](../rules/60-qa-evidence-is-mandatory-and-machine-checked.md)).

## Traps

- Two agents on one account or one data set break each other's rounds: give each its own data.
- The single agent window has one mouse and keyboard: one agent drives it at a time.
