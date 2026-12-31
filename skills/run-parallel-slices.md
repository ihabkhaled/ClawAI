# Skill — run a big task as parallel slices

Use it for every big task, without being asked. The orders live in one place:
[rules/48, Parallel slices](../rules/48-lint-and-test-only-what-changed.md#parallel-slices). This is only the how.

## Steps

1. **Slice.** List the parts, and for each: the files it owns, its model, "medium" effort, what it must report.
2. **One owner per shared file** (locales and `i18n.types.ts`, `adr-index.md`, `package.json` and the lockfile, generated files).
3. **Start them together**, in one message, so they run in parallel.
4. **Brief each one**: goal, scope, owned files, read-only or not, no git, no real hooks on the shared tree, the Akinator
   knowledge delta by path ([rules/65](../rules/65-akinator-runs-on-every-change.md)), report length.
5. **As each ends**: read its result, check the evidence, start the next slice in the same turn.
6. **Merge and land** (orchestrator only): integrate, `npm run knowledge:build`, gates, commit in small batches
   ([rules/77](../rules/77-work-lands-in-small-slices.md)).
7. **Repeat** until nothing is left. Show the board while it runs ([rules/79](../rules/79-every-progress-answer-shows-the-board.md)).

With the ClawAI coding agent, each sub-agent drives it through its own part, one at a time in the single window.

## Which model

[skills/choose-the-subagent-model.md](choose-the-subagent-model.md).
