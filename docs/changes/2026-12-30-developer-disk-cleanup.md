# Developer disk: report, safe cleanup and compaction

Date: 2026-12-30. Asked by: the owner. Rule: [rules/81](../../rules/81-the-developer-disk-is-kept-clean.md).

Before: nothing measured or cleaned the development machine; agents left copies behind and the Docker disk file only
grew. After: `npm run disk:check` / `disk:clean`, a compaction script for the owner, a rule and a runbook.

Business: none for customers; the owner's machine stays usable.
Product: no user-facing change.
Technical: cleanup removes only regenerable files and never a Docker image, container or volume. The Docker build
cache limit (`builder.gc.defaultKeepStorage`, 20GB) was already set on the owner's machine and is not the cause.
The copies came from one-off agent scripts, not from repository scripts or hooks, so the cleanup runs on its own:
`container-reap.mjs` on every push from the push container, and from `disk:clean`.
Tests: see [the QA record](../qa-evidence/2026-12-30-developer-disk-cleanup.md).
