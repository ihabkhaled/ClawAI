# 77 — Work lands in small slices, each with its own branch, worktree and ledger entry

**Status:** STRICT, process (owner decision, 2026-12-12) · **Owner:** tooling ·
**Extends:** [rules/23](23-git-commits-hooks-and-release-gates.md) (the hooks still gate every commit),
[rules/34](34-gate-economy-and-machine-resources.md), [rules/48](48-lint-and-test-only-what-changed.md),
[rules/60](60-qa-evidence-is-mandatory-and-machine-checked.md), [rules/39](39-worktree-branch-completion-pr-and-release-notes.md) ·
**ADR:** [ADR-294](../docs/13-adr/adr-294-work-lands-in-small-slices-with-a-ledger.md)

**Built status, stated plainly.** Added in this change, under `tools/slice/`: `npm run slice:start`, `slice:check`,
`slice:land`, `slice:status`, `slice:queue`, `slice:lease` and `slice:hold`. **On (owner approved 2026-12-12):** the `slice` label, repository auto-merge and delete-branch-on-merge, the deploy hold
(`CLAW_DEPLOY_HOLD`, read by `release.yml`) and the CI step for the tunables ratchet. **Not on:** branch protection on `main`
(required `ci-success`) and the release bot's right to push past it, so `gh pr merge --auto` would not wait for CI.
**Superseded 2026-12-17 (owner):** work goes straight to `main` without a pull request; see item 7.

## Purpose

One batch changed about 700 files across many concerns. It took hours to land, a red CI on any part held all of it, a
conflict touched everything, and every agent ran its own build and test jobs at once, saturating the CPU and RAM of the
machine. A big batch cannot be reviewed, cannot be rolled back in parts, and cannot tell the owner what is done. A slice is
small enough to land alone and big enough to mean something.

## Applies to

Every agent and person, in every tool, that changes the repository. A one-line doc fix is a slice of one file; the rule
costs it one command.

## Mandatory rules

1. **A slice is one concern, worked in the main folder (owner order, 2026-12-24).** All work for ClawAI, the coding agent and the watchdog
   sits in the main folder of its repository, on `main`, where the owner sees it in Source Control. It replaces the branch and worktree per
   slice of 2026-12-12. One session owns each folder and is the only one that runs git there. Sessions and subagents agree who writes each
   file before writing, and nobody runs stash, reset, checkout or a plain pull while work is unsaved (bringing the folder up to date is item 18). A side copy (`npm run slice:start`) is used
   only when it cannot be avoided, and is landed and removed the same day. Why: work held in side copies was invisible to the owner.
2. **There is no file cap.** `npm run slice:check` **warns** above 80 files (advisory) and says what to split. A slice that
   changes the lockfile runs **alone**: only the `package.json` manifests that explain it ride with it.
3. **Scoped checks only.** Lint, typecheck and test the changed files and the workspaces they belong to
   ([rules/48](48-lint-and-test-only-what-changed.md)). Build only when a **shared package, a config or a Dockerfile**
   changed. The hooks and CI run the rest ([rules/23](23-git-commits-hooks-and-release-gates.md)).
4. **Heavy local jobs go through the queue.** Tests, typecheck, build and browser runs start as
   `npm run slice:queue -- <command>`. There are **4 slots** on the machine; the rest wait their turn
   ([rules/34](34-gate-economy-and-machine-resources.md)). A job started outside the queue while other slices run is a defect.
5. **One shared dev stack.** Live tests (`https://claw.local`) take the lease: `npm run slice:lease -- acquire <slice>`,
   renew while testing, `release` when done. Never start a second stack for a slice, and never stop another slice's stack.
6. **The lead lands everything.** One session pushes to `main`, so two landings never race. Agents, and other sessions, hand over
   their worktree with the file list, the test output, the QA record and a commit message.
7. **The lead pushes straight to `main`, with no pull request (owner order, 2026-12-17).** It replaces the pull request flow of
   2026-12-12. One landing at a time, and only onto a green, quiet `main` (the last commit's CI passed and its release commit is
   in): rebase, run every commit and push hook, check changed-lines coverage locally (`tools/coverage/changed-lines.mjs`, because
   GitHub runs that check only on pull requests), push fast-forward only, then read **every** GitHub check with
   `npm run ci:watch -- --sha <sha>` before the next landing. A second push too early cancels the first commit's CI and leaves it
   without a green result. **Before a push, wait until the CI run of the newest commit on `main` has ended:** a new push cancels that
   run, and only a green run releases. Agents never push: they hand the finished worktree to the lead. `slice:land` still opens a pull request; use it
   only when the owner asks for one.
   **Size:** 2 to 3 related slices per commit, about one landing an hour. Never a commit every few minutes, never a bulk one.
8. **A red CI is fixed by the same agent, with no retry limit** on the fixing, because a slice is small and the cause is in
   it. Each wait is **capped at 40 minutes**; after **3 identical failures** change the approach (read the log, bisect,
   ask) instead of pushing the same fix again. A commit on `main` may not stay red: nothing else lands before its fix. A flaky test is
   fixed at its cause or quarantined, not retried ([rules/23](23-git-commits-hooks-and-release-gates.md) rule 7).
   The wait is `npm run ci:watch -- --sha <sha>`: it exits 0 only when every check for the commit is green ([rules/23](23-git-commits-hooks-and-release-gates.md) rule 8).
9. **Generated files are regenerated, never hand-merged.** `.ai/**`, the workspace `AGENTS.md`, the per-model routers and the
   inventory snapshot come from `npm run knowledge:build`. **Locale files and the ADR index are union-merged** (keep both
   sides' additions, then run the checks). **The lockfile is a slice of its own**: never resolve its conflict by hand,
   regenerate it from the merged `package.json` files.
10. **A dependent slice waits for the merge, then continues from `main`.** If slice B needs slice A, B does not stack on A's
    branch. B waits for A to merge, rebases onto `main`, and records a **handoff note in the ledger** (what A landed, what B
    assumes, what to re-verify).
11. **`npm run slice:status` is the reconciler.** It compares the ledger with git and GitHub and prints every disagreement.
    **A batch is never called done while it exits 1.** Done is: every slice **MERGED**, or **PARKED** with a reason **and
    shown to the owner**.
12. **A scoped QA evidence record per slice.** The slice records the lanes its change can touch with real output. A lane the
    slice **cannot** touch is `NOT_RUN` with a one-line reason **naming what the slice changed** (for example "docs-only
    slice: changed `rules/76` and `skills/`, no UI or API surface"). The owner approved this as the way rule 60 is applied to
    slices; a `NOT_RUN` without that reason is still rejected, and a lane the slice does touch is still walked
    ([rules/60](60-qa-evidence-is-mandatory-and-machine-checked.md)).
13. **Deploys.** A single slice deploys automatically as `main` moves. A **wave of 3 or more slices** uses
    `npm run slice:hold -- on --wave <name> --reason "<why>"` so **one** deploy goes out at the end, in **dependency order**
    (auth-service before the services that read it); `slice:hold -- off` releases it. The hold variable is read by CI only
    after the owner approves that workflow change; until then the lead holds the deploy by not merging the last slice.
14. **Never check the whole codebase, anywhere, for any reason (owner decision, 2026-12-12, strict).** Local lint, typecheck, test,
    build, knowledge and receipt runs cover **only the files the slice changed and the workspaces they belong to**. A
    receipt, pre-push or pre-commit run that walks every workspace of a clean tree is a defect, not a safety margin: it takes
    about 25 minutes, saturates the machine and proves nothing about code the slice did not touch. GitHub CI is the one place
    that runs everything, on GitHub's machines. If a tool has no scoped mode, fix the tool in the same slice (give it a
    `--scope` or a changed-files list) before running it; never "run it once to be safe".
15. **Finished work is pushed at once, without asking (owner, 2026-12-04 and 2026-12-24).** Checked and green means pushed, in related
    batches; it never piles up as hundreds of uncommitted files. Only work that still needs a check waits. **Exception (owner,
    2026-12-31):** big testing or long work is not committed or pushed step by step; it goes out once, when the whole batch
    is satisfactory ([rule 48](48-lint-and-test-only-what-changed.md#parallel-test-rounds) item 5). Test everything live before the
    push, so a batch is one deployment and not a loop of commit, deploy, test.
16. **Keep going (owner, 2026-09-09, repeated 2026-12-11).** Take the next approved task without stopping between batches. First check that
    a recorded task is still open. What waits on the owner is parked and asked at the end. Work called an experiment is not committed.
17. **The ClawAI coding agent does the work (owner, 2026-12-24).** It writes, tests, commits and pushes, with its own subagents. The Claude
    sessions brief it, watch, review and lead. When it fails, fix it, release it, install it and give it the same task again. Why: our
    product is proven and improved by real work. Its runs stay under the spend limit of [rules/44](44-live-verification-before-done.md).
18. **`git pull` before doing anything (owner, 2026-12-24).** The session that owns a main folder brings it up to date with origin before
    work starts. With unsaved work it runs `npm run main:pull`, never stash, `reset --hard` or checkout
    ([rules/23](23-git-commits-hooks-and-release-gates.md) item 10).
19. **Nobody waits idle for a deployment (owner, 2026-12-25).** A tested batch follows
    [rule 48, Parallel test rounds](48-lint-and-test-only-what-changed.md#parallel-test-rounds). Finishing is a pipeline, not a chain of steps:
    - **One subagent follows the release** (CI, release commit, deploy, live check). It writes the live checks while it waits. Its goal is a
      release that **contains** the commit: when a newer version goes out, the lead moves the goal to it, because it holds the older ones.
    - **At the same time other subagents** write code, test locally, review, and prepare the next batches up to a commit that passed every
      hook. With several independent parts that is **10 to 15 subagents in each session** ([rules/64](64-subagent-model-selection.md) names the
      model). One owner per file; each batch agent has its own clone for the rehearsal, and the main folder stays the place where work is seen.
    - **Tested locally means committed and pushed at once** (big testing and long work follow item 15 instead). The one wait left is the CI run and release commit of the newest `main` commit
      (item 7); several finished batches then go out in one push. A running deployment is no reason to wait: deployments queue.
    - **The lead keeps everything moving**: when an agent ends, its result goes to the next step and the agent, or a new one, gets the next
      task in the same turn. A batch that depends on another one is prepared on top of it, and one that does not goes first.
      Why: waiting for each deployment left about 1,000 finished files uncommitted in two repositories.

## Prohibited patterns

- A lead or a subagent that only waits for a deployment, a review or another session while finished or open work exists.
- A multi-concern batch, or "one more thing" added to an open slice.
- Finished work left in a side copy, or two sessions writing one file without agreeing.
- Stacked branches (B branched from A's branch), or two slices both editing the same generated file.
- Starting a heavy job outside `slice:queue`, or a second dev stack for a slice.
- Running the whole repository's lint, test, build, knowledge or receipt gate, locally, for any slice, in any tool (rule 14).
- `--no-verify` (the one owner-approved case is the
  [Smart App Control runbook](../docs/11-runbooks/runbook-smart-app-control-blocks-native-binaries.md) step 3), a force-push to `main`,
  or landing on a red `main` anything but its fix.
- Hand-editing a generated file or hand-resolving the lockfile.
- Opening a pull request for a slice, or pushing to `main` from two sessions at once.
- Turning on branch protection, auto-merge or the deploy-hold read in CI without the owner's explicit approval.
- Calling a batch done while `slice:status` exits 1, or deleting a PARKED slice's ledger entry to make it exit 0.
- Retrying the same fix a fourth time against the same failure.
- A `NOT_RUN` lane with no reason, or a reason that does not name what the slice changed.

## Correct pattern

```bash
npm run slice:start -- shared-settings-seed       # branch slice/<name> + worktree ../claw-slices/<name> + ledger entry
cd ../claw-slices/shared-settings-seed
# ... change one concern, with its tests and docs ...
npm run slice:queue -- npx vitest related <changed files>   # a heavy job takes a slot
npm run slice:check                                # file count, concerns, lockfile alone, merge conflict probe
# the lead, when main is green and its release commit is in:
git fetch origin main && git rebase origin/main    # settle conflicts, then commit through the hooks
git push origin HEAD:main                          # fast-forward only, through the pre-push hook
npm run ci:watch -- --sha "$(git rev-parse HEAD)"  # exit 0 only when every GitHub check is green (40 min cap)
npm run slice:status                               # must exit 0 before the batch is called done
```

## Enforcement

- **The tools** (`tools/slice/`): `slice:check` refuses a lockfile mixed with other files and a merge that would conflict, and
  warns above 80 files; `slice:status` exits 1 on any disagreement; `slice:queue` and `slice:lease` serialize heavy work and
  the dev stack. Tests: `tools/__tests__/slice-ledger.test.mjs` and the tests beside each tool. **All added in this change.**
- **Git hooks and CI** gate every commit and push as before ([rules/23](23-git-commits-hooks-and-release-gates.md)).
- **GitHub settings** (protected `main`, required `ci-success`, auto-merge, delete branch on merge): auto-merge and
  delete branch on merge are on; protection and required `ci-success` are **not on** (the release bot pushes with the built-in token).
  A red `main` is caught by `ci:watch` after each push, and `release.yml` releases only a commit whose CI passed.
- **QA evidence** check per record ([rules/60](60-qa-evidence-is-mandatory-and-machine-checked.md)).
- **Review checklist** for what no tool sees: one concern, the handoff note, the `NOT_RUN` reasons.

## Related skills

- [commit-and-push-each-change](../skills/commit-and-push-each-change.md) — the one-commit, one-push loop inside a slice.
- [run-gates-once-and-land](../skills/run-gates-once-and-land.md) — receipts, so a gate runs once per tree.
- [run-the-qa-team](../skills/run-the-qa-team.md) — the lanes a slice does touch.

## Related context

- [ADR-294](../docs/13-adr/adr-294-work-lands-in-small-slices-with-a-ledger.md) — why a short branch with auto-merge.
- [CI pipeline](../docs/08-runtime-devops/ci-cd-pipeline.md#slices) — what CI does with a slice.
- [rules/39](39-worktree-branch-completion-pr-and-release-notes.md) — worktree branches, pull requests and release notes.

## Definition of done

- [ ] One concern, one `slice/<name>` branch, one worktree, one ledger entry.
- [ ] Scoped checks run through `slice:queue`; live tests held the lease.
- [ ] Pushed straight to `main` by the lead, with every GitHub check of that commit read and green.
- [ ] Generated files regenerated; the lockfile, if touched, was a slice alone.
- [ ] A scoped QA record: every lane run or `NOT_RUN` with a reason naming what the slice changed.
- [ ] `npm run slice:status` exits 0: every slice MERGED, or PARKED and shown to the owner.
- [ ] For a wave of 3 or more slices, one deploy at the end, in dependency order.
