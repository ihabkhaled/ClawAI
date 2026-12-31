# Every chat opens with the board, and big tasks and test rounds run in parallel

Date: 2026-12-31.

## Before

The progress board rule existed only as text, parallel work was one line about 4 to 5 sub-agents, and nothing listed what
had shipped with or without a document.

## After

- A `SessionStart` hook (`.claude/hooks/progress-board.mjs`) prints the board in every new Claude Code chat or window.
- [Rule 48](../../rules/48-lint-and-test-only-what-changed.md#parallel-slices) orders parallel slices for every big task and
  [parallel test rounds](../../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds), with two runbooks.
- `npm run record` answers "is it documented"; the release regenerates [shipped-record.md](shipped-record.md).
- Default effort for sub-agents is medium.

## Kept

[Rule 64](../../rules/64-subagent-model-selection.md) stays authoritative: Haiku reads, and never runs Playwright, manual,
API or automation QA. The orders of 30 December named Haiku for test runs; that part was not applied. The owner can change
it in rule 64.

## Why

Owner orders of 30 and 31 December: the same instructions had to be repeated in every chat.
