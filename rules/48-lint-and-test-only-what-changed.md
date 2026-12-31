# 48 — Lint and test only what changed

**Status:** active · **Owner:** tooling · **Introduced:** 2026-09-17

The repo has dozens of workspaces and thousands of spec files (live counts:
`.ai/manifests/repository.json`, `.ai/manifests/tests.json`). A gate that scales
with the repo instead of with the change is a gate people start bypassing.

<a id="parallel-slices"></a>

## Parallel slices: every big task, every time (NON-NEGOTIABLE)

Owner order, repeated many times, latest 2026-12-30. Every agent, every tool, no command. **Never wait to be asked again.**

1. **Cut every big task into slices** and run them with many sub-agents **in parallel**.
2. **One orchestrator** (the "brain" model) splits, reviews, merges and commits. Sub-agents never run git.
3. **At least 3 to 4 agents per big feature** (deep research, coding agent). The session keeps at least 4 to 5 running: one big
   task in 4 to 5 parts, 3 to 4 tasks in about 3 parts each.
4. **Haiku** does read-only work, never QA. **Sonnet** does normal work. **Opus** takes the hard work
   ([rule 64](64-subagent-model-selection.md)).
5. **Medium effort**, unless the owner says otherwise.
6. **An agent finishes, the next slice starts** in the same turn. Never stop while work remains.
7. **One owner per file.** Nobody edits a tree a release gate is reading. One agent at a time drives the single agent window.

One small or serial change is not a big task: at most two agents.
Procedure: [skills/run-parallel-slices.md](../skills/run-parallel-slices.md).

<a id="parallel-test-rounds"></a>

## Parallel test rounds (NON-NEGOTIABLE)

**The testing workflow, VERY STRICT** (owner, 2026-12-31). Every agent and tool, no command. This is the one canonical
text; other files link here.

1. **Plan every round first, then split.** List all cases and split them across **8 to 10 agents**, at most about 10 cases
   each (50 cases = 5 agents x 10). **Never one agent with 50.** Launch them together and refill a finished slot.
2. **Test everything before acting.** Never stop, fix or push at the first bug. A blocked case is set aside with its
   reason and the agent continues with the rest; blocked cases are rerun once unblocked.
3. **Collect every bug** (UI, UX, front end, back end) in one list, then **hand them all at once to fixer sub-agents**,
   one owner per file.
4. **Before committing, smoke test and recheck the whole feature locally**, not only the fixed bugs.
5. **One commit and one push, only when satisfied with the whole batch.** During big testing or long work, never commit
   or push step by step to look like progress: a deploy takes about an hour. Use judgement and keep working. This
   overrides "finished work is pushed at once" ([rule 77](77-work-lands-in-small-slices.md) item 15) for such work.
   While the batch deploys, **keep testing locally; never wait**.
6. **After the deploy, a quick production smoke check only.** No full rounds on production.
7. **Report live progress** as cases done/total and bugs found, on the [progress board](79-every-progress-answer-shows-the-board.md).

Limits that still apply:

- **Model** ([rule 64](64-subagent-model-selection.md)): **Haiku never runs QA.** It may only compare output already
  captured. Running QA, writing tests and fixing use a mid or the main model.
- **No pentest on production** ([rule 69](69-security-pass-on-every-change.md)); live abuse trials target local or dev only.
- **No paid credit on tests:** mock first, cheapest model, the spend limits of [rule 44](44-live-verification-before-done.md).
- **Protect the machine:** no heavy test run while a commit or push is running; one local stack, shared.
- One report file per agent; one orchestrator merges and commits.

It is the testing form of [Parallel slices](#parallel-slices): the same file ownership and no-git limits apply.
A few checks are not sliced. Procedure: [skills/run-parallel-test-rounds.md](../skills/run-parallel-test-rounds.md).

## What the hooks already do for you

- **pre-commit** lints and formats only the staged files (Oxlint, no cache, with
  `--max-warnings 0`), and typechecks only the workspaces the staged
  change affects — after rebuilding any shared package whose `dist` is stale.
- **pre-push** runs `vitest related` for the directly changed workspaces (the
  whole suite only when a config, `package.json` or test setup changed),
  typechecks the dependents of a changed shared package, and builds the
  directly changed workspaces. Full dependent suites run in CI.
- Both run affected workspaces in a bounded parallel pool (`CLAW_GATE_JOBS`).

## The rules

1. **Lint changed files only.** Run `node tools/lint/lint-files.mjs <files>` on changed files; use --fix only
   when formatting is intended. Never lint a whole workspace for a file edit.
2. **Run only matching tests.** For a changed TypeScript implementation, run
   its matching spec; when a spec is created or changed, run that spec. Never
   run all workspace or repository tests for a scoped change.
3. **Typecheck the workspace you touched.** `npm run typecheck` is per-workspace
   already; run it in that folder, not at the root.
4. **Do not re-prove an unchanged tree.** `npm run gates:receipt` runs the
   hook gates once over the staged tree and records each one that passed; the
   hooks then skip exactly those gates for exactly that tree. Which gate a
   receipt can skip is the table in
   [rules/34](34-gate-economy-and-machine-resources.md) rule 4 — never a gate it
   did not run.
5. **Never bypass hooks.** --no-verify and other hook bypasses are prohibited
   by ADR-061, even when a user asks. Reduce cost with changed-file checks and
   tree-bound receipts.

6. **A slice runs scoped checks.** Changed files and their workspaces only; a build
   only when a shared package, a config or a Dockerfile changed; heavy jobs through
   `npm run slice:queue` ([rules/77](77-work-lands-in-small-slices.md)).

**Format the changed files only:** `npx prettier --write <paths>`, never a directory and never `npm run format`. One directory run rewrote
about 300 unrelated files (2026-09-30).

**No agent opens a window on a person's desktop** and none takes the focus, not even minimized: no headed browser, no visible editor, no
browser tool with a real window (owner, 2026-11-28). Run headless, in a container with a virtual display, or in CI; otherwise report
SKIPPED. Why: a new window interrupts what the person is doing.

## What this costs when ignored

A one-file change ran the full lint pass for a workspace (tens of seconds to
minutes), then the full test suite, then the hooks ran their own scoped versions
of both — three times the work for one edit, most of it on files nobody touched.

## The commands

```bash
# after editing
node tools/lint/lint-files.mjs path/to/changed.ts path/to/other.ts
npx vitest run path/to/changed.spec.ts

# typecheck the touched workspace when required by its validation lane
npm run typecheck

# then
git add <explicit paths> && git commit && git push
```

## TypeScript runs side by side, deliberately

`typescript` is pinned to **6.0.3** and `typescript7` is an alias for
**7.1.2**. That is not drift — it is the arrangement Microsoft documents for
running the new compiler alongside tooling that has not caught up.

- **Build and typecheck use 7.1.2**, through `tools/typescript/run-ts7.mjs`,
  which resolves the `typescript7` alias. This is what `npm run build` and
  `npm run typecheck` actually execute.
- **The typescript-eslint rule library uses the 6.x API.** Oxlint itself does not need TypeScript, but the
  `@typescript-eslint/eslint-plugin` rules its plugins load (a root dev dependency, ADR-310) do not support TS 7.0
  (typescript-eslint#10940). Bumping the plain `typescript` dependency to 7.1.2 breaks those rules **repo-wide**
  — including the `lint-staged` step in pre-commit, so nobody can commit.

If you need to raise the compiler, raise the `typescript7` alias. Leave
`typescript` on 6.x until typescript-eslint ships TS 7 support.

Related: [`rules/34-gate-economy-and-machine-resources.md`](34-gate-economy-and-machine-resources.md)

## Lessons from the 2026-10-03 landing (a 14-item batch, red CI, high agent spend)

6. **Test the change, not the suite.** `npx vitest related <changed files>` runs only the
   specs that import what you touched; `git diff --name-only HEAD` feeds it. One workspace
   suite at the end, and only when `related` is not enough. Never `npm test` at the root.
7. **A CI job that runs only when one workspace changed must build the shared packages.**
   `runtime-v2-coverage` and `runtime-v2-redis` were skipped for weeks, then a chat change
   woke them and they failed with "Failed to resolve entry for @claw/shared-utilities" (no
   `dist`). Any new `needs.changes`-gated job copies the "Build shared packages" step.
   Code whose programs exist only in its image (the convert worker: qpdf, poppler, 7zz,
   ffmpeg) is tested there: a change to it or to `shared-convert` also builds the image, and
   `image-scan` runs its smoke script inside. A unit test skipped on a runner is not a pass.
   Only images that ship are built there: a Dockerfile under `scripts/qa/` belongs to a test tool and is left out.
8. **After `git pull`, stale Prisma clients still need regenerating.** Upstream moved
   `shared-types`, `shared-utilities` and the Prisma schemas; the stale local `dist` and
   Prisma clients made pre-commit typecheck fail in services nobody touched. The hooks now
   rebuild any shared package whose `dist` no longer matches its source, in dependency
   order (`npm run affected:shared-build` does the same by hand). Prisma clients are not
   rebuilt for you: run `npm run prisma:generate --workspace=<service>` in a service that
   fails on a missing model, then retry once.
9. **Change a seed value, grep for the old number.** Free allowance 2 -> 10 left one spec
   asserting the catalog still said 2 and turned CI red. `rg` the old value across specs,
   docs and ADRs in the same change.
10. **Agents are not free, and large work is split.** How many, which model and who commits:
    [Parallel slices](#parallel-slices) above. A lead runs `knowledge:build` and the gates after it has integrated the slices.
11. **Prefer the cheap proof.** A headless probe that prints a time series (scrollTop vs
    height every 500 ms) found the streaming-scroll bug faster than four full e2e rounds.
    A live-model e2e asserts relative properties (moved up at least 40 px), not absolute
    ones that depend on how long the model happens to answer.
12. **A headed browser cannot open in the agent session.** Run Playwright headless, keep
    screenshots, and tell the user to run `npx playwright test --headed` themselves.
13. **Commit subjects stay under 100 characters** (commitlint) and end with the attribution
    line. A too-long subject fails after the 4-minute hook run, so check length first.
14. **Hooks stay enabled.** Never use --no-verify. A receipt skips only the gates it
    ran (rules/34 rule 4); it never skips lint-staged, knowledge generation, or CI.
15. **A test that passes on a re-run is flaky, not fixed.** Quarantine it per
    [`testing/flaky-test-policy.md`](../testing/flaky-test-policy.md). The hooks no
    longer re-run a failing suite against a second base, which used to hide exactly this.

## Enforcement

- Mechanism: none automated. Review only. Choosing the narrow scope and keeping sub-agents busy has no automated check.
