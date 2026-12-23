---
name: never-push-a-red-github-check
summary: Before a push, catch what GitHub would fail (gates:receipt including ci:parity, which runs install-less workflow jobs in a clean export); after the push, watch the run with ci:watch until every check is green; a red check is diagnosed from its failed log, fixed at the root and pushed again.
task_keywords:
  [
    red check,
    red ci,
    ci failed,
    github check,
    ci:parity,
    ci:watch,
    watch the run,
    workflow failed,
    ERR_MODULE_NOT_FOUND,
    no install step,
    gates:receipt,
    push,
    green,
  ]
applies_to: [.github/workflows, tools/gates, tools/slice]
required_rules:
  [
    23-git-commits-hooks-and-release-gates,
    77-work-lands-in-small-slices,
    34-gate-economy-and-machine-resources,
  ]
affected_workspaces: []
required_tests: [tools/__tests__/ci-parity.test.mjs, tools/__tests__/ci-watch.test.mjs]
required_docs:
  [rules/23-git-commits-hooks-and-release-gates.md, docs/08-runtime-devops/ci-cd-pipeline.md]
validation_lane: npm run ci:parity -- --all, then git push, then npm run ci:watch
---

# Skill: never push a red GitHub check

The owner's standard (2026-12-12): every GitHub check is green, anything GitHub would fail is caught locally and
automatically before the push, and after the push the run is watched until it is green. The incident behind it:
`ai-native-os / Deploy rehearsal` ran `npm run knowledge:test:rehearsal` after `setup-node` only, with no dependency
install, and failed on `ERR_MODULE_NOT_FOUND 'yaml'`. Locally (node_modules present) and in the Linux receipt (which runs
`npm ci` first) the same script passed.

## When to use

- Every push. A slice, a fix, a docs change, a workflow edit: no exceptions.
- A GitHub check is red, or you are about to edit a workflow job.

## Procedure

1. **Before the push.** `npm run gates:receipt` proves the tree once (typecheck, tests, build, root checks) and now includes
   `npm run ci:parity -- --all`: every workflow job with no install step (no `./.github/actions/prepare`, no `npm ci`)
   has its plain `npm run`, `node <file>` and `npx` steps run in a clean `git archive` export of the tree, outside the
   repository, with no `node_modules`, `CI=true` and the Node major of the job's `setup-node`. The pre-push hook runs
   `ci:parity --changed` (only steps the diff can affect; a pass is cached by tree). Steps with expressions, secrets,
   matrix values, shell pipelines, docker, curl or git push are listed as skipped, so read that list: a skipped step is
   not a proven one. A multi-line script is skipped as a whole, but the `node <file>` files it starts are still
   import-checked: a tool that a no-install job loads must not statically import a package (load it lazily).
   The receipt runs the suites without CI's environment and without coverage. For a large change, run each changed
   workspace the way the `test` job of `ci.yml` does: export its `env` block, add `--coverage` and the floor printed by
   `node tools/coverage/thresholds.mjs flags <workspace>`. On 2026-12-23 that difference turned four suites red after a
   green receipt: a named `*_SERVICE_URL` switches on the allow-list of internal hosts, the coverage counter makes a
   loop over characters 4 to 12 times slower, and a coverage floor is only checked when every test passes. Give a speed test
   an input on which slow code needs many seconds and a limit several times what clean code takes on CI, and prove it
   by making the code slow once.
2. **Push** through the hooks (`git push`, never `--no-verify`). Check the real exit code and
   `git log origin/<branch>..HEAD` is empty.
3. **After the push.** `npm run ci:watch -- --sha <sha>` (default: `HEAD`). It prints one line per run and job as it
   changes, exits 0 only when every run for the commit is success or skipped, 1 with the failing job names and the first
   failing step's last 40 log lines (tokens scrubbed), 2 when `gh` is unavailable, 4 after the 40-minute cap. A re-run
   counts by its latest attempt. `--with-release` also waits up to 10 minutes after CI is green for the release and deploy
   runs the release bot starts. Authentication is `gh`'s own (`GH_TOKEN` or `gh auth`); never paste a token.
4. **Red.** Read the failed log it printed (or `gh run view <id> --log-failed`), name the root cause, fix it at the root,
   run `gates:receipt` again, push again, watch again. There is no limit on fixing; after **3 identical failures** change the
   approach (reproduce in a clean export with `npm run ci:parity -- --all --no-cache`, bisect, ask) instead of pushing the
   same fix. A flaky test is quarantined, not re-run until it passes ([rule 23](../rules/23-git-commits-hooks-and-release-gates.md) rule 7).
5. **A job that fails parity** needs its install step (`uses: ./.github/actions/prepare`) or a script that stops importing
   a dependency. Workflow edits are reviewed like any other change.

## Done

The change is done when `ci:watch` exits 0 for the pushed commit, not when the push returns.
