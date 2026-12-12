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
`slice:land` watches the pull request's CI itself and merges only when it is green; read "auto-merge" below as that.

## Purpose

One batch changed about 700 files across many concerns. It took hours to land, a red CI on any part held all of it, a
conflict touched everything, and every agent ran its own build and test jobs at once, saturating the CPU and RAM of the
machine. A big batch cannot be reviewed, cannot be rolled back in parts, and cannot tell the owner what is done. A slice is
small enough to land alone and big enough to mean something.

## Applies to

Every agent and person, in every tool, that changes the repository. A one-line doc fix is a slice of one file; the rule
costs it one command.

## Mandatory rules

1. **A slice is one concern.** One branch `slice/<name>`, one git worktree `../claw-slices/<name>`, one ledger entry. Open
   it with `npm run slice:start -- <name>`. Never work two concerns in one worktree, never in the main checkout.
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
6. **Hybrid landing.** An agent lands a **single-workspace** slice itself with `npm run slice:land`. The **lead** lands
   every slice that crosses services, touches a shared package, carries a migration, or touches billing or money.
7. **A slice lands as a short-lived branch plus a pull request labelled `slice`.** The hooks gate every commit and push
   (no `--no-verify`, ever). The pull request is merged by **auto-merge when green** once the owner has approved GitHub
   settings: `main` protected with the required `ci-success` check and **not** "require branch to be up to date", auto-merge
   allowed, delete branch on merge, and the release bot allowed to push to `main`. **Until the owner approves them, the
   lead merges.** An agent never turns these settings on.
8. **A red CI is fixed by the same agent, with no retry limit** on the fixing, because a slice is small and the cause is in
   it. Each wait is **capped at 40 minutes**; after **3 identical failures** change the approach (read the log, bisect,
   ask) instead of pushing the same fix again. A flaky test is quarantined, not retried ([rules/23](23-git-commits-hooks-and-release-gates.md) rule 7).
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

## Prohibited patterns

- A multi-concern batch, or "one more thing" added to an open slice.
- Working in the main checkout, or two concerns in one worktree.
- Stacked branches (B branched from A's branch), or two slices both editing the same generated file.
- Starting a heavy job outside `slice:queue`, or a second dev stack for a slice.
- Running the whole repository's lint, test, build, knowledge or receipt gate, locally, for any slice, in any tool (rule 14).
- `--no-verify`, a force-push to `main`, or merging with a red `ci-success`.
- Hand-editing a generated file or hand-resolving the lockfile.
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
npm run slice:land -- --paths <explicit,paths> --message-file msg.txt --summary "<what the slice changed>" --watch
                                                   # commits through the hooks FIRST, then rebases on origin/main
                                                   # (a conflict aborts cleanly, exit 2), pushes slice/<name>, opens the
                                                   # PR labelled `slice`, and with --watch waits for CI (40 min cap per
                                                   # wait; exit 3 = red, fix and run it again; exit 0 = merged)
npm run slice:status                               # must exit 0 before the batch is called done
```

## Enforcement

- **The tools** (`tools/slice/`): `slice:check` refuses a lockfile mixed with other files and a merge that would conflict, and
  warns above 80 files; `slice:status` exits 1 on any disagreement; `slice:queue` and `slice:lease` serialize heavy work and
  the dev stack. Tests: `tools/__tests__/slice-ledger.test.mjs` and the tests beside each tool. **All added in this change.**
- **Git hooks and CI** gate every commit, push and pull request as before ([rules/23](23-git-commits-hooks-and-release-gates.md)).
- **GitHub settings** (protected `main`, required `ci-success`, auto-merge, delete branch on merge): auto-merge and
  delete branch on merge are on; protection and required `ci-success` are **not on** (the release bot pushes with the built-in token).
  Enforcement of "merge when green" is `slice:land`'s own CI watch.
- **QA evidence** check per record ([rules/60](60-qa-evidence-is-mandatory-and-machine-checked.md)).
- **Review checklist** for what no tool sees: one concern, the handoff note, the `NOT_RUN` reasons.

## Related skills

- [commit-and-push-each-change](../skills/commit-and-push-each-change.md) — the one-commit, one-push loop inside a slice.
- [run-gates-once-and-land](../skills/run-gates-once-and-land.md) — receipts, so a gate runs once per tree.
- [run-the-qa-team](../skills/run-the-qa-team.md) — the lanes a slice does touch.

## Related context

- [ADR-294](../docs/13-adr/adr-294-work-lands-in-small-slices-with-a-ledger.md) — why a short branch with auto-merge.
- [CI pipeline](../docs/08-runtime-devops/ci-cd-pipeline.md#slices) — what CI does with a slice pull request.
- [rules/39](39-worktree-branch-completion-pr-and-release-notes.md) — worktree branches, pull requests and release notes.

## Definition of done

- [ ] One concern, one `slice/<name>` branch, one worktree, one ledger entry.
- [ ] Scoped checks run through `slice:queue`; live tests held the lease.
- [ ] A pull request labelled `slice`, merged (by auto-merge once approved, otherwise by the lead) with a green `ci-success`.
- [ ] Generated files regenerated; the lockfile, if touched, was a slice alone.
- [ ] A scoped QA record: every lane run or `NOT_RUN` with a reason naming what the slice changed.
- [ ] `npm run slice:status` exits 0: every slice MERGED, or PARKED and shown to the owner.
- [ ] For a wave of 3 or more slices, one deploy at the end, in dependency order.
