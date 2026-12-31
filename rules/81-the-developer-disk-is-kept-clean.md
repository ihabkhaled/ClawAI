# 81 - The developer disk is kept clean

**STRICT.** An agent leaves the machine as it found it. The disk filled on 2026-12-30: the Docker disk file held
511 GB for 297 GB of data, one long-lived push container held 100 GB of old copies, and temp copies, swap files and
editor downloads held tens of GB more.

1. A temporary repository copy or worktree is deleted by the agent that made it, in the same task, as soon as its
   patch or commit is saved. A copy inside a container (`claw-linux-push` and the like) too.
2. A copy never gets its own `node_modules` or `builds/*.vsix` unless a command needs them; remove them after it.
3. One-off containers run with `--rm`. A long-lived one holds one working copy, not one per task.
4. Container copies are also reaped by machine: `tools/dev/container-reap.mjs` runs on every push from the
   container and from `disk:clean`. From an idle, unused copy it deletes only `node_modules` and `.next`, plus idle
   CodeQL databases. It never deletes a copy: nothing can prove its work is saved. `/work`, the push checkout, is never
   touched.
5. Before a heavy batch run `npm run disk:check`; after it `npm run disk:clean`.
6. Never `docker system prune -a` or `docker volume prune`; images, containers and volumes are removed only with the
   owner's yes, by name.
7. Docker Desktop is stopped or compacted only when no agent is working (`scripts/ops/docker-compact.ps1`).

**Mechanism:** `tools/dev/disk-cleanup.mjs` (tests in `tools/__tests__/disk-cleanup.test.mjs`); items 1-3 and 7 are
checked in review; item 4 is `.husky/pre-push` (tests in `tools/__tests__/container-reap.test.mjs`).

Runbook: [skills/keep-the-developer-disk-clean.md](../skills/keep-the-developer-disk-clean.md).
