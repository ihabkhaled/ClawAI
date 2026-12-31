# ADR-294: Work lands in small slices, each with its own branch, worktree and ledger entry

- Status: Accepted (2026-12-12, owner decision). Tools added in this change; Owner approved 2026-12-12: the `slice` label, repository auto-merge, delete-branch-on-merge and the CI read of the deploy hold are **on**. Branch protection on `main` is **not** on (see below).
- Related: [rules/77](../../rules/77-work-lands-in-small-slices.md), [rules/23](../../rules/23-git-commits-hooks-and-release-gates.md), [rules/34](../../rules/34-gate-economy-and-machine-resources.md), [rules/48](../../rules/48-lint-and-test-only-what-changed.md), [rules/60](../../rules/60-qa-evidence-is-mandatory-and-machine-checked.md), [rules/39](../../rules/39-worktree-branch-completion-pr-and-release-notes.md), [CI pipeline](../08-runtime-devops/ci-cd-pipeline.md#slices)

## Context

One batch changed about 700 files across many concerns and took hours to land. A red CI on any one part held the whole batch.
A conflict anywhere touched everything. Every agent ran its own tests, typecheck and build at the same time, which saturated
the CPU and the RAM of the machine until the editor and the dev stack stalled. The owner could not tell which part was done,
and a rollback meant reverting all of it. Nothing recorded which parts existed, which were merged, which were abandoned.

## Decision

1. **A slice is one concern**: branch `slice/<name>`, git worktree `../claw-slices/<name>`, and an entry in a local ledger
   (`.ai/local/slices.json`, git-ignored) with its state, its pull request and its dependencies. There is no file cap; the tools
   warn above 80 files, and a lockfile slice runs alone.
2. **Scoped checks**: changed files and their workspaces; a build only when a shared package, a config or a Dockerfile changed.
3. **Heavy jobs run through one machine-wide queue with 4 slots** (`slice:queue`). Live tests share one dev stack through a
   lease with a TTL (`slice:lease`). Both are advisory files, not services, and never start or stop a container.
4. **Hybrid landing.** An agent lands a single-workspace slice itself (`slice:land`); the lead lands slices that cross services,
   touch a shared package, carry a migration or touch billing.
5. **Short branch, pull request labelled `slice`, auto-merge when green.** Auto-merge is **off** until the owner approves the
   GitHub settings: protected `main` with the required `ci-success` check and without "require branch to be up to date", auto-merge
   allowed, delete branch on merge, and the release bot allowed to push to `main`. Until then the lead merges.
6. **A red CI is fixed by the same agent, with no retry limit**; each wait is capped at 40 minutes, and after 3 identical failures
   the approach changes.
7. **Generated files are regenerated, never hand-merged**; locale files and the ADR index are union-merged; the lockfile is a slice
   of its own.
8. **A dependent slice waits for the merge**, continues from `main`, and leaves a handoff note in the ledger.
9. **`slice:status` is the reconciler.** It compares the ledger with git and GitHub and exits 1 on any disagreement; a batch is done
   only when every slice is MERGED, or PARKED and shown to the owner.
10. **A scoped QA record per slice.** Lanes the slice cannot touch are `NOT_RUN` with a one-line reason that names what the slice
    changed. The owner approved this as how [rules/60](../../rules/60-qa-evidence-is-mandatory-and-machine-checked.md) applies to a slice.
11. **Deploys.** A single slice deploys automatically. A wave of 3 or more slices sets a hold (`slice:hold`), so one deploy goes out at
    the end in dependency order (auth-service before the services that read it). The hold is a local file plus the GitHub variable
    `CLAW_DEPLOY_HOLD`; no workflow reads it until the owner approves that change.

## Options considered

| Option                                               | Why not                                                                                                                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stacked branches** (B on top of A on top of ...)   | A change to the bottom rewrites everything above it; one red slice blocks every slice above it; conflicts are resolved N times; review and revert are no smaller than the batch.      |
| **Push to `main` with queued CI**                    | `main` is red between a push and its fix; a bad slice has already deployed (a push to `main` deploys) before CI says so; a queue still serializes every slice behind the slowest one. |
| **Short branch, PR, auto-merge when green** (chosen) | The merge happens only on a green `ci-success`; a red slice blocks only itself; a revert is one pull request; no one needs to be awake to merge.                                      |
| One big batch with better tooling                    | The cost is the size. Tooling makes the same 700 files faster, not reviewable or revertible.                                                                                          |

## Consequences

- Many small pull requests instead of one; `slice:status` is the one place that says what is merged, parked or stuck.
- The machine stays usable: at most 4 heavy jobs at once, one dev stack with one holder.
- A slice that needs another waits for its merge, so a long dependency chain is slower end to end than a batch would be. That cost
  is accepted for the smaller blast radius.
- Many merges to `main` means many deploys unless a wave is held; a held deploy ships several slices together, so the rollback of
  one of them is a revert pull request, not a redeploy of the previous image.

## Trade-offs and residual risks

- **Branch protection is not on, so `gh pr merge --auto` would merge at once.** Auto-merge is allowed on the repository, but with no
  required check it does not wait for CI; `slice:land` therefore watches CI itself and merges only when green (`CLAW_SLICE_AUTOMERGE` stays
  off). Protecting `main` needs a ruleset that lets the release bot (the built-in token) push, which is not set up. `slice:status` shows a green pull request that has not merged.
- **Without "require branch to be up to date" two slices can each be green and red together.** The next slice's CI and the post-merge
  CI on `main` are the check. The risk is accepted for throughput; the fix for a red `main` is a revert slice.
- **A held deploy has no CI enforcement yet.** The hold variable is set, but until a workflow reads it every push to `main` still deploys.
- **The ledger is local** (`.ai/local/slices.json`, per machine). Two machines do not share it; `slice:status` reconciles with git and GitHub,
  which are shared.
- **The advisory 80-file warning can be ignored.** Review reads it; it is not a gate.
- **`NOT_RUN` per slice weakens rule 60 on purpose.** A reason that does not name the change is still rejected, and a slice that
  touches a surface still walks that lane.

## Addendum, 2026-12-17: straight to main, no pull request

**Decision (owner).** The lead pushes each landing straight to `main`; no pull request is opened. Landings are medium-sized: 2 to 3 related
slices, about one an hour.

**Why.** Twelve pull requests in one night each waited for two full CI runs (once on the pull request, once on `main`), and the owner reads
`main`, not pull requests.

**What it costs, and the answer.** CI now runs after the commit is on `main`, so a red commit is possible. Every hook runs first on the exact
commit, changed-lines coverage is checked locally, landings are serialized, and nothing lands on a red `main` but its fix. `release.yml`
still releases only a commit whose CI passed, so a red commit never deploys by itself.

**Would change it.** Two people landing at once, or more than an occasional red `main`: go back to pull requests with a merge queue.

## Amendment, 2026-12-31 (owner): test all, then fix all, then one push

A tested batch is planned and split across 8 to 10 agents, tested completely, fixed in one pass by fixer sub-agents,
rechecked locally and pushed once; production gets a smoke check only. It replaces "each agent fixes its own bugs as it
finds them". Big testing or long work is also not committed or pushed step by step: one push when the whole batch is
satisfactory, which overrides "push finished work at once" for such work (a deploy takes about an hour). Why: fixing and pushing at the first bug cost repeated deployments and left cases untested. Canonical text:
[rules/48, Parallel test rounds](../../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds).

## Rollback

The tools are additive and the ledger is a git-ignored file. Stop using `slice:*` and land with the normal loop of
[rules/23](../../rules/23-git-commits-hooks-and-release-gates.md); nothing in the repository depends on a slice branch existing.
Turn the GitHub settings off in the repository settings if the owner had approved them. Remove a `CLAW_DEPLOY_HOLD` left on
(`slice:hold off`, or delete the repository variable), otherwise a wave's hold would suppress a later deploy once a workflow reads it.

## Status

Accepted. `tools/slice/` and the npm scripts are added in this change. Not on: GitHub auto-merge, branch protection, delete branch
on merge, the release bot's right to push to `main`, and the CI step that reads `CLAW_DEPLOY_HOLD`. Each needs the owner's
explicit approval and is off by default.
