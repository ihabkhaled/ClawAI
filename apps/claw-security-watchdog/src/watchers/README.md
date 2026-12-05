# src/watchers/

Every subsystem lives here, one directory per domain, built independently of this skeleton. See
the service [`README.md`](../../README.md), "Adding a new watcher", for the exact contract
(`index.ts` exporting `start()`, imports from `../../shared/*`).

This directory is intentionally empty in the skeleton commit — it exists only so `src/main.ts`
has something to `readdir()` on first boot, and so `git` tracks the directory before any watcher
is added.
