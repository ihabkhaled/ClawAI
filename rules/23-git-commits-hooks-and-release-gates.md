# 23 — Git Commits, Hooks, and Release Gates

## Purpose

Quality gates run where they are cheap and correct. The hooks prove the change
itself, fast; CI proves it against the whole repository; release runs only on a
green CI. This rule is the **single canonical home** for how a change lands and
what each gate runs. Every other file links here instead of restating it.

## Applies to

Every commit and push in the repo; `.husky/*`; `tools/gates/*`; `tools/affected/*`;
`.github/workflows/*`.

## Landing a change

```bash
npm run affected:list              # which workspaces your change touches, and why
git add <explicit paths>           # never -A, never .
git commit                         # the hook gates the staged change (see the matrix)
git push origin <branch>           # the hook gates every pushed ref's tree; then CI
```

That is the whole loop. An agent runs **nothing else by hand** for a normal
change: the hooks run the right gates for the change type, scoped to what
changed, and CI runs the rest. Optional, when you want one proof up front
instead of two hook runs: `npm run gates:receipt` after staging — it runs the
hook gates over the staged tree once and records what passed, so the hooks skip
exactly those gates for exactly that tree
([rules/34](34-gate-economy-and-machine-resources.md) rule 4).

Before release: `npm run release:preflight` runs the all-workspace gate.

### Landing as a slice ([rules/77](77-work-lands-in-small-slices.md))

Work lands as small one-concern slices; the hooks gate every commit and push inside a slice exactly as above.
Added in this change (`tools/slice/`): `npm run slice:start -- <name>` opens branch `slice/<name>` and worktree
`../claw-slices/<name>`; `slice:check` (file count, lockfile alone, merge-conflict probe); `slice:queue -- <cmd>` (heavy
jobs, 4 slots); `slice:lease` (the one shared dev stack); `slice:land` (a pull request, only when the owner asks for one); `slice:status`
(the reconciler: a batch is not done while it exits 1); `slice:hold` (one deploy for a wave of 3 or more). The lead
pushes straight to `main` with no pull request, one landing at a time (owner order, 2026-12-17, rule 77 item 7).

## What the hooks run

**pre-commit** (staged changes only):

1. `lint-staged` — `oxlint --fix` with zero warnings allowed (`tools/lint/lint-files.mjs`) and
   `prettier --write` on the staged files. Touching a file means leaving it with
   zero warnings. The two run in sequence on each file, Prettier last, because
   lint-staged runs separate globs concurrently and a late linter fix once
   re-wrote a formatted file (CI's formatting ratchet then failed). The CI
   `Policy` job is advisory: it never blocks Release.
2. Secret scan — `gitleaks git --staged` with `.gitleaks.toml`. Besides the default rules it carries custom rules for project-specific secrets, such as `claw-default-admin-password` (2026-11-28): the retired default admin password must never return to any file. Without gitleaks
   installed it warns loudly and continues; CI scans every commit.
3. Auto-sync (`tools/gates/autosync.mjs`, [ADR-202](../docs/13-adr/adr-202-every-gate-is-satisfied-by-plain-git-commit-and-push.md)) —
   prunes format/lint baseline entries that can no longer apply, records declared
   coverage thresholds, and pins a newly advisory'd production dependency
   (`tools/security/audit-fix.mjs`, throttled to 6 h). It updates the package and
   refuses a lockfile that names a package it does not hold: `npm ci` and
   `npm audit` both accept one, and the service then fails to start. A major bump
   it prints still needs the dependent's own tests. Each fix is staged and
   printed as an `autosync:` line. Baselines only shrink; nothing is weakened.
4. Knowledge layer — regenerate `.ai/**`, workspace `AGENTS.md` and the
   inventory snapshot, stage them, verify links, docs and contradictions
   ([rules/24](24-generated-files-and-knowledge-freshness.md)); records a
   `knowledge` receipt for the staged tree.
5. Root checks + typecheck — a lockfile change runs `npm ci --dry-run`; a lint
   config change runs `architecture:check` and lints real files; a root tsconfig
   change typechecks the workspaces extending it. Then every workspace the staged
   change affects is typechecked, after any stale shared package is rebuilt in
   dependency order.

**commit-msg** — commitlint (conventional subject, body lines ≤ 200) and
`docs:impact`: a `Docs:` trailer, and the docs of every mapped code area the
commit touches ([rules/63](63-docs-move-with-code.md)).

**pre-push** (`tools/gates/pre-push.mjs`; before the gates, `tools/gates/self-heal.mjs`
commits a stale generated tree as `chore(knowledge): refresh generated files` and a
pending dependency pin as `chore(deps)` through the normal hooks, then stops once so
you re-run `git push`; it scaffolds, never fills, a missing QA record; every pushed ref read from stdin; base
resolved as `origin/HEAD` → `origin/main` → `main`, fetched if missing, never
guessed; a stacked branch sets `CLAW_GATE_BASE=<parent branch>`):

1. `knowledge:verify` + `audit:check` — skipped when pre-commit's receipt covers
   the tree.
2. Root checks again, plus `npm run knowledge:test:fast` when `tools/`,
   `scripts/` or `.husky/` changed, and `architecture:check` when
   `tools/lint/architecture/` changed.
3. Typecheck of the workspaces that depend on a changed shared package.
4. Tests of the directly changed workspaces — `vitest related` when only source
   under `src/` changed, the whole suite otherwise (also when the changed file
   list is too long for one Windows command line).
5. Build of the directly changed workspaces.

A pushed ref whose tree is not checked out passes only when receipts cover all
five gates for its tree. Workspaces run in a bounded pool (`CLAW_GATE_JOBS`).

Between the self-heal and QA-evidence steps and these five gates runs the **security
step** (`tools/security/pre-push-security.mjs`, [rules/69](69-security-pass-on-every-change.md)):
gitleaks over the commits being pushed, `npm audit` over every dependency including
development tools (an unreviewed high or critical advisory fails the push), and every
workflow action pinned to a commit SHA. gitleaks missing or older than 8.25.1, or no
network for `npm audit`, prints a loud SKIPPED warning and the push continues: CI runs
the same scans, and a skipped check is never reported as passed. A receipt cannot
skip this step; it proves a tree, while a secret or an advisory is judged at push time.

Three workflows are advisory and never block Release: `start-check.yml` (starts the image of each changed
service, every service nightly), `research-quality-benchmark.yml` (path-filtered, offline
research quality thresholds) and `uptime-check.yml` (every 10 minutes from GitHub, so a dead server still raises
an alarm; no commit can run it).

## Gate matrix by change type

| Change type                                                                         | pre-commit                                                                  | pre-push                                                                                                       | CI (`ci.yml` + `ai-native-os`)                                                                                          | By hand                                                                       |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Docs only** (`*.md` anywhere)                                                     | prettier, secret scan, knowledge + docs checks (rules/63). No code gate.    | knowledge (skipped via receipt). No code gate.                                                                 | knowledge freshness + integrity (docs checks), format ratchet, secrets, CodeQL, QA evidence                             | nothing                                                                       |
| **Single-workspace source**                                                         | oxlint, zero warnings + prettier, secret scan, knowledge, typecheck         | `vitest related`, build                                                                                        | setup, lint ratchet, typecheck, test + coverage floor, changed-lines coverage, build, policy                            | nothing                                                                       |
| **Shared package** (`packages/*`)                                                   | + stale shared `dist` rebuilt in order; typecheck package + all dependents  | related tests of the package, typecheck of dependents, build of the package                                    | the full matrix of every dependent                                                                                      | nothing                                                                       |
| **Prisma schema**                                                                   | typecheck of the service (against its current client)                       | related tests / suite, build                                                                                   | setup regenerates every client; static, test, build of the service                                                      | `npm run prisma:generate --workspace=<svc>` and the migration (rules/52)      |
| **Frontend** (`apps/claw-frontend`)                                                 | frontend oxlint, zero warnings + prettier, knowledge, typecheck             | `vitest related`, `next build`                                                                                 | as single-workspace, frontend suite sharded + merged coverage; `lighthouse.yml`                                         | the browser lanes of rules/60 (Playwright, device matrix)                     |
| **Root config or lockfile**                                                         | root checks (`npm ci --dry-run` / Oxlint config loads / tsconfig typecheck) | root checks                                                                                                    | every workspace (root invariant), `npm audit`, OSV scan (advisory)                                                      | nothing                                                                       |
| **CI or workflow** (`.github/**`)                                                   | prettier, secret scan, knowledge                                            | tooling tests (workflow shape tests), pinned-action check, `workflow-lint` (needs actionlint)                  | every workspace, actionlint + shellcheck, the new or changed jobs themselves                                            | install actionlint and shellcheck                                             |
| **A workflow job with no install step**                                             | —                                                                           | `ci-parity`: its plain steps run in a clean export, no `node_modules` (receipt-cached by tree)                 | the job itself                                                                                                          | `npm run ci:parity -- --all`                                                  |
| **Hooks or tools** (`.husky`, `tools`, `scripts`)                                   | prettier, secret scan, knowledge                                            | tooling tests (`knowledge:test:fast`), `architecture:check` for `tools/lint/architecture/`                     | every workspace, tooling tests, deploy rehearsal when deploy paths changed                                              | nothing                                                                       |
| **Any change** (the security pass, [rules/69](69-security-pass-on-every-change.md)) | gitleaks over the staged diff                                               | gitleaks over the outgoing commits, `npm audit` (every dependency), pinned actions; never skipped by a receipt | `secrets`, `codeql`, `osv-scan` (advisory), `policy` audit; weekly `security-scan` (whole history, moderate audit, OSV) | `npm run security:check` for any non-prose change (no command for prose-only) |
| **A version** ([rules/70](70-dependency-upgrades-only-move-up.md))                  | `no-downgrade`, staged tree; no receipt skips it                            | `no-downgrade` per pushed range; no receipt skips it                                                           | `changes`: `no-downgrade`, lockfile report                                                                              | `npm run deps:check`, `npm ls --all`                                          |

CI job by job, and how a red job blocks release:
[`docs/08-runtime-devops/ci-cd-pipeline.md`](../docs/08-runtime-devops/ci-cd-pipeline.md).

One gate runs only in CI because it needs a Docker daemon: `healing-sandbox`, where a hostile stand-in agent tries to leave the
self-healing repair container. If it is red, fix the container limits in `tools/healing`; never relax the test.

## Mandatory rules

1. **Let the hooks gate the change.** Commit, let pre-commit run; push, let
   pre-push run. Do not pre-run the same gates by hand "to be safe" — that pays
   twice ([rules/34](34-gate-economy-and-machine-resources.md)). A hook failure is
   a real problem in what you staged: fix it.
2. **`--no-verify` is banned** ([ADR-061](../docs/13-adr/adr-061-git-hook-policy-no-bypass.md)),
   as is any other hook bypass. A receipt skips only gates it ran.
3. **Conventional commits** — `feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert`,
   subject ≤ 100 chars, no sentence/start/pascal/upper case, body lines ≤ 200
   chars, and a `Docs:` trailer ([rules/63](63-docs-move-with-code.md)).
4. **Explicit paths when staging** — `git add <path> …`, never `git add -A`/`.`
   (it sweeps in parallel work).
5. **Push each commit before starting the next one.** CI only sees what is pushed;
   `git log --oneline origin/<branch>..HEAD` must be empty before you stage the
   next change. The only exception is an explicit user instruction not to push.
6. **Prefer reversible git actions** — a new commit over an amend; confirm before
   force-push or `reset --hard`.
7. **A flaky test is quarantined, not retried** — per
   [`testing/flaky-test-policy.md`](../testing/flaky-test-policy.md). The hooks
   never re-run a failing suite.
   **A test must not fail because the machine is busy.** A speed test counts the thread's CPU time (`cpuMs()` in the
   workspace's `cpu-time.fixtures.ts`) or compares n with 4n, never a wall clock, and is shown to fail with the slow
   code put back. Work that is not being measured (compiling and loading a module, many simulated clicks, a real
   pipeline) is loaded outside the test or gets a named limit whose comment says it is not a speed limit.
8. **After the push, watch until green.** A push is not done when it returns: run `npm run ci:watch -- --sha <sha>`
   (the lead, or the slice tool, runs it; `--with-release` also waits for the release and deploy runs). Every GitHub
   check must end green. A red check is read from its failed log, fixed at the root and pushed again, with no limit on the
   number of fixes; after **3 identical failures** change the approach. What GitHub would fail must be caught before the
   push: `npm run gates:receipt` includes `ci:parity`, which runs every workflow job that has no dependency-install step
   in a clean `git archive` export (no `node_modules`), the case the Linux receipt cannot see because it installs first
   ([skill](../skills/never-push-a-red-github-check.md)). A tool a no-install job loads (such as `tools/affected/index.mjs`)
   imports no package statically: `ci:parity` walks the imports of every `node <file>` a multi-line step starts.
   The receipt and the pre-push also run CI's per-workspace **lint ratchet** (`tools/lint/ratchet.mjs check`) for every
   workspace the change touches: lint-staged only sees the staged files, so an import-order error elsewhere in the
   workspace used to reach GitHub (the 2026-12 `fr.ts` failure).
   The deploy itself is `deploy-production.yml`: it calls `deploy-attempt.yml` once, and a second time on a fresh runner only when
   the first runner never reached the server. Its jobs are registered in `tools/gates/registry.mjs`; the `Verdict` job decides
   ([runbook](../docs/11-runbooks/runbook-deploy-ssh-unreachable.md)).
9. **Nothing a hook starts may inherit the hook's repository.** git exports `GIT_DIR` to every hook, and a child that
   keeps it acts on this repository from any directory. A push from a slice worktree on 2026-12-17 ran the tooling tests
   that way: their `git init`, `git config` and `git commit` made the shared config bare, set a test identity and put
   fixture commits on the slice branch. `tools/gates/pre-push.mjs` now drops those variables before it starts a gate
   (`tools/lib/hook-git-env.mjs`), and every tooling test that creates a repository imports `tools/lib/test-git-env.mjs`
   first. If it ever happens again: `core.bare` back to `false`, remove the `[user]` and `[commit]` sections and
   `core.autocrlf` the tests wrote, and reset the branch to its last real commit.

10. **`git pull` before doing anything** (owner order, 2026-12-24; it widens the order of 2026-09-29). Every session first brings the
    main folder up to date with origin, before any work and again before a commit. With no unsaved work, pull with rebase. With unsaved
    work a plain pull is refused: run `npm run main:pull` (`tools/slice/pull-main.mjs`). It fetches, moves `main` forward only and
    merges the few files changed on both sides three-way, keeping every unsaved line, CRLF files included. It never runs stash,
    `reset --hard` or checkout on unsaved work. It refuses, and changes nothing, on a clash, on local commits that diverged, off `main`,
    while `index.lock` exists, or when another program saved one of the files meanwhile. Your version of every merged file is kept in
    `.git/main-pull/<time>/unsaved/`. **Work that was taken from this folder and came back through `main`:** a file that holds the
    incoming text plus added lines is kept as it is. A file whose incoming lines you have edited since still clashes, because git
    cannot tell your edit from an older copy: compare it with `git diff origin/main -- <file>`, save a copy outside the folder, make
    the file equal to the incoming one, run the command again, and put your later edits back. In another repository with the same need: `node <ClawAI>/tools/slice/pull-main.mjs --repo <folder>`.
    One session per folder does it, never two at the same minute.

## Prohibited patterns

- `--no-verify` (or any hook bypass) on commit or push.
- Running lint/typecheck/test/build across every workspace for a scoped change.
- Re-running by hand the gates the hooks are about to run on the same tree.
- `git add -A` / `git add .` when staging.
- Committing again while an earlier commit is unpushed.
- A non-conventional commit subject, or a commit with no valid `Docs:` trailer.

## Enforcement

- **Hooks** — `.husky/pre-commit`, `.husky/commit-msg`, `.husky/pre-push`,
  delegating to `tools/gates/*` and `tools/affected/index.mjs`.
- **CI** — `.github/workflows/ci.yml`; `CI success` gates `release.yml`.
- **Tests** — `tools/__tests__/security-check.test.mjs`, `tools/__tests__/hook-git-env.test.mjs`, `tools/__tests__/gate-correctness.test.mjs`,
  `tools/__tests__/gate-receipt.test.mjs`, `tools/__tests__/affected-ci.test.mjs`,
  `tools/__tests__/ai-native-workflow.test.mjs`, `tools/__tests__/ci-gates.test.mjs`.
- **Generated files** — [rules/24](24-generated-files-and-knowledge-freshness.md#generated-artifacts-are-a-hard-gate-never-optional).

## Related

- [rules/34](34-gate-economy-and-machine-resources.md) — receipts, concurrency, machine resources.
- [rules/48](48-lint-and-test-only-what-changed.md) — testing and linting only what changed.
- [rules/63](63-docs-move-with-code.md) — docs move with code.
- [skills/commit-and-push-each-change](../skills/commit-and-push-each-change.md) ·
  [skills/run-gates-once-and-land](../skills/run-gates-once-and-land.md).

## Definition of done

- [ ] Committed and pushed through the hooks; no bypass.
- [ ] Conventional subject, explicit paths, a valid `Docs:` trailer.
- [ ] `git log --oneline origin/<branch>..HEAD` is empty.
- [ ] CI green, including `CI success`.

## Automated commits

The required CI job named Commit quality uses the same range and tree checks for human
and automated PRs. It runs independently of npm installation. Internal release and
advisory writers run the same entry point with the automation flag on their local
candidate before pushing, including after a remediation rebase. See the
[CI pipeline](../docs/08-runtime-devops/ci-cd-pipeline.md#automated-change-diagnostics)
for ownership and failure handling.

On main, a missing `Docs:` line, a stale audit snapshot or a knowledge problem is a warning and
never stops a release; in a pull request it fails. A new check that says nothing about the
product, its safety or its tests gets the same split. Fix a warning in the next commit.

The gate registry tracks commit-quality separately from pr-feedback. The feedback
job only reports a result and cannot turn a failed check into a pass.
