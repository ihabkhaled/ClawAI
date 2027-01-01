# CI/CD Pipeline

The canonical description of what GitHub Actions runs for a change, what each job
proves, and how a red job stops a release. What the local hooks run before CI, by
change type, is the gate matrix in
[rules/23](../../rules/23-git-commits-hooks-and-release-gates.md#gate-matrix-by-change-type).

## Workflows

| Workflow                                                                                   | Trigger                                                 | Role                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`ci.yml`](../../.github/workflows/ci.yml)                                                 | every pull request; push to main/develop                | Required checks feed `CI success`; Policy is advisory.                                                                                                                                                                                                                                                                |
| [`ai-native-os.yml`](../../.github/workflows/ai-native-os.yml)                             | push to main/develop; pull request                      | Separate advisory checks for knowledge, docs, QA and tooling                                                                                                                                                                                                                                                          |
| [`start-check.yml`](../../.github/workflows/start-check.yml)                               | push to main touching a service folder; nightly; manual | Advisory: starts service images against throwaway stores ([below](#service-start-check-advisory))                                                                                                                                                                                                                     |
| [`release.yml`](../../.github/workflows/release.yml)                                       | `CI` completed successfully on main                     | Version bump, tag, GitHub release, then deploy                                                                                                                                                                                                                                                                        |
| [`deploy-production.yml`](../../.github/workflows/deploy-production.yml)                   | called by `release.yml`                                 | Deploys the exact release commit                                                                                                                                                                                                                                                                                      |
| [`deploy-attempt.yml`](../../.github/workflows/deploy-attempt.yml)                         | called by `deploy-production.yml`                       | One runner's attempt at the rollout over SSH                                                                                                                                                                                                                                                                          |
| [`dependency-remediation.yml`](../../.github/workflows/dependency-remediation.yml)         | daily cron; manual                                      | Pins patched releases of new production advisories and pushes one `chore(deps)` commit (ADR-202)                                                                                                                                                                                                                      |
| [`security-scan.yml`](../../.github/workflows/security-scan.yml)                           | weekly cron; manual                                     | Whole-history gitleaks, `npm audit` over every dependency at moderate and above, OSV-Scanner (rules/69)                                                                                                                                                                                                               |
| [`lighthouse.yml`](../../.github/workflows/lighthouse.yml)                                 | frontend paths                                          | Lighthouse CI budgets and accessibility                                                                                                                                                                                                                                                                               |
| [`research-quality-benchmark.yml`](../../.github/workflows/research-quality-benchmark.yml) | research-service, packages or benchmark paths; manual   | Offline [research quality gate](../../tools/research-benchmark/README.md); does not hold back a release                                                                                                                                                                                                               |
| [`uptime-check.yml`](../../.github/workflows/uptime-check.yml)                             | every 10 minutes (often late); manual                   | Two jobs: the public health URL answers, and `/api/v1/watchdog-check` says ok ([watchdog runbook, section 5](../11-runbooks/runbook-security-watchdog-setup.md#5-the-outside-check-on-the-watchdog-itself)). A backstop: the quick alarm is an outside monitor ([backups runbook](../11-runbooks/runbook-backups.md)) |

Node comes from [`.nvmrc`](../../.nvmrc) in every workflow: the exact version production images are built with (ADR-330). Third-party actions are
pinned to commit SHAs; downloaded tools (gitleaks, actionlint, OSV-Scanner) are pinned to a
version and a SHA-256.

## How a red job blocks a release

`release.yml` runs only when the `CI` workflow concluded `success` for a push to
main. `CI success` fails whenever any required job it aggregates failed or was cancelled,
or when a job that applies to the change was skipped. It lists every failed job, not just the first. Policy is marked
`continue-on-error: true` and excluded from the aggregate. `ai-native-os.yml`
runs independently, so its failures cannot change the `CI` workflow conclusion.

`release.yml` also regenerates [`docs/changes/shipped-record.md`](../changes/shipped-record.md) from both repositories
and puts it in the release commit; a failure there is a warning, never a stopped release
([rules/63](../../rules/63-docs-move-with-code.md#the-shipped-record)).

## How jobs are cut

[`ci-job-boundaries.test.mjs`](../../tools/__tests__/ci-job-boundaries.test.mjs) enforces these:

- One job proves one thing. A job waits only for `changes` and `setup` (merged and changed-lines coverage also wait
  for the tests they read), so a failed check never stops or hides another one.
- A job is either required (listed in `CI success`) or advisory (`policy`, `osv-scan`). The two never share a job, and
  nothing waits for an advisory one. The checks inside `policy` all run, whatever the one before them said.
- Test suites are long, so each has its own job. Lint, typecheck and build take seconds per workspace, so each of
  those kinds is shared by many workspaces ([`ci-run.mjs`](../../tools/affected/ci-run.mjs)): every workspace runs and
  each failure is named in the log, the annotations and the summary.
- The four CodeQL jobs do not follow a data flow from one partition into another. Services only share code through
  `packages/**`, which all four scan; the few other imports that cross are pinned in a test.

## `ci.yml` jobs

| Job                                       | Runs when                                                    | Proves                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `changes`                                 | always                                                       | Affected workspaces; deploy paths; changed Dockerfiles. No check of its own: every other job waits for it                                                                                                                                                                      |
| `dependency-direction`                    | always                                                       | No version moved down (rules/70)                                                                                                                                                                                                                                               |
| `setup`                                   | any workspace affected                                       | One `npm ci` (cached by OS + Node + lockfile hash), shared packages built in dependency order, every Prisma client generated (`npm run prisma:generate`)                                                                                                                       |
| `lint`                                    | any workspace affected                                       | One job, every affected workspace reported by name. Oxlint: no error, no warning above `tools/lint/warnings-baseline.json`                                                                                                                                                     |
| `typecheck`                               | any workspace affected                                       | One job, every affected workspace reported by name                                                                                                                                                                                                                             |
| `test`, `test-shard`                      | one job per affected workspace, or per shard of a split one  | The suite passes with `--coverage`; a whole suite meets its coverage floor. A PostgreSQL service gives the `*.postgres.spec.ts` files one migrated database per run (`tools/vitest/spec-database.setup.mjs`), on a host port below 32768 so no outgoing connection can hold it |
| `coverage-merge`                          | a sharded workspace was tested                               | Merged shard coverage meets the workspace floor (no single shard sees the whole suite)                                                                                                                                                                                         |
| `changed-lines-coverage`                  | pull requests                                                | Lines the PR adds or changes in workspace source meet `changedLines` on their own                                                                                                                                                                                              |
| `runtime-v2-coverage`, `runtime-v2-redis` | chat-service affected                                        | Runtime V2 security coverage and the Redis Lua authority                                                                                                                                                                                                                       |
| `build`                                   | any workspace affected, right after `setup`                  | Each affected workspace builds: the frontend in its own job, the rest together                                                                                                                                                                                                 |
| `policy`                                  | always                                                       | Advisory formatting ratchet; coverage thresholds and lint baseline; production `npm audit`; actionlint (with shellcheck)                                                                                                                                                       |
| `secrets`                                 | always                                                       | gitleaks over every commit the push or PR adds, with `.gitleaks.toml`                                                                                                                                                                                                          |
| `codeql`                                  | always                                                       | CodeQL default suite for javascript-typescript; a finding not in `tools/security/codeql-accepted.json` fails, unless it is only in a test file or a local QA script (then a warning)                                                                                           |
| `codeql-partitions`                       | always                                                       | The parallel CodeQL jobs (`.github/codeql/*.yml`) scan every file one whole scan would                                                                                                                                                                                         |
| `osv-scan`                                | always                                                       | OSV-Scanner (pinned release and checksum) over `package-lock.json`, development tools included; advisory like `policy`                                                                                                                                                         |
| `image-scan`                              | a production Dockerfile changed (never one of `scripts/qa/`) | The image builds; Trivy finds no fixable HIGH/CRITICAL vulnerability and no HIGH/CRITICAL Dockerfile misconfiguration                                                                                                                                                          |
| `submodule-integrity`                     | always                                                       | The coding-agent submodule pointer exists upstream                                                                                                                                                                                                                             |
| `healing-sandbox`                         | always                                                       | A hostile stand-in agent stays inside the self-healing repair containers (`tools/healing/__tests__`)                                                                                                                                                                           |
| `CI success`                              | always                                                       | Required gates above; Policy is advisory                                                                                                                                                                                                                                       |

The `test` job of `claw-incident-service` has one extra step, `node tools/incident/adversarial-suite.mjs check`: every
B4 case of the [adversarial catalog](../16-quality-engineering/wolverine-adversarial-suite-catalog.md) is claimed in
`apps/claw-incident-service/adversarial-cases.json` by a test that exists and is not skipped, or is listed there as not
covered with a reason. A change that does not affect that service never runs it.

Matrix jobs do not install or build anything themselves: the local
[`prepare`](../../.github/actions/prepare/action.yml) action restores
`node_modules` from the setup job's cache (falling back to `npm ci` on a miss) and
downloads the `build-outputs` artifact (`packages/*/dist`, `apps/*/src/generated`).
Lint runs on Oxlint, the only linter (ADR-310), which keeps no cache. The few warnings only
Oxlint reports are reviewed in `tools/lint/reviewed-warnings.json`; `npm run lint:fixtures` (also in `tooling-tests`) proves every enabled rule fires.

A root-invariant change (lockfile, root config, CI, tooling) or an unavailable
comparison base selects every workspace.

The conversion worker's image is also built when `apps/claw-convert-worker` or `packages/shared-convert` changes, and
the job then runs every engine inside it with the production limits (`scripts/qa/convert-worker-smoke.sh`).

A change of `.nvmrc` or `docker/node-runtime.yml` selects **every** production Dockerfile (27 on 2026-12-24), because
`npm run node:bump` changes the base image of all of them without touching one. All of them, not a sample: each image
installs its own system packages and native modules and is scanned on its own. The jobs run side by side and the
recorded ones took about 1.5 to 3.5 minutes each; a version change is rare. `Dockerfile.dev` images are not built. Each job ends after 45 minutes at the latest, so a build
that hangs cannot hold every later push. If GitHub cancels a run because a newer push arrived, that push does not select
these images again: wait for the run, as [rules/77](../../rules/77-work-lands-in-small-slices.md) item 7 says.

The old Prisma 7 history, `apps/<service>/deprecated-prisma7-migrations/`, is reference only and nothing runs it. The
commit-quality job fails when a file there is added, edited or removed, and `image-scan` fails an image that holds any of
it ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

`image-scan` runs once per changed production Dockerfile. Every image is built from the repository root,
except `tools/healing/Dockerfile`: it is built from the coding agent submodule, which the job fetches first, and it
carries no `npm`, like the service images ([ADR-246](../13-adr/adr-246-production-images-install-from-the-lockfile.md)).
Reproduce it with the same Trivy version the pinned
action installs (0.70.0 on 2026-11-30; the job log names it). The image scan runs with `timeout: 20m`: the
research image ships Chromium and did not finish within Trivy's 5 minute default. A finding is fixed in the image, never ignored
([rules/72](../../rules/72-production-images-install-from-the-lockfile.md)). A change only to `package-lock.json`
does not rebuild any image in CI, although it changes what every image installs; the weekly dependency scan and the
production build cover that case.

## What stops a release

Release runs only when `CI success` is green. A **skipped** job never fails it. Two jobs are normally skipped on a
push to `main`: `image-scan` when no Dockerfile changed (GitHub then shows the raw name
`Image scan (${{ matrix.dockerfile }})`), and `changed-lines-coverage`, which runs on pull requests only.
`policy` and `osv-scan` are advisory and are not required. A CodeQL finding only in a test file or a local QA
script is a warning ([rule 69](../../rules/69-security-pass-on-every-change.md)); in shipping code it blocks.

## `ai-native-os.yml` jobs

| Job                   | Proves                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `knowledge-freshness` | `.ai/**`, workspace `AGENTS.md` and the inventory snapshot match the tree                                                 |
| `knowledge-integrity` | `knowledge:verify` (links, docs checks, no hook bypass, contradictions, no empty suite) + coverage of the knowledge index |
| `qa-evidence`         | every feat/fix/perf product commit has a valid `docs/qa-evidence/` record (rules/60)                                      |
| `tooling-tests`       | `npm run knowledge:test:fast` — every tooling test except the deploy rehearsal                                            |
| `deploy-rehearsal`    | only when deploy paths changed: the end-to-end deploy rehearsal (`knowledge:test:rehearsal`)                              |
| `architecture-rules`  | the architecture lint rules' tests (`tools/lint/architecture`)                                                            |

Deploy build guards (`scripts/deploy-prod.sh`): `CLAW_DEPLOY_BUILD_TIMEOUT` (10800 s
whole-build cap) and `CLAW_DEPLOY_BUILD_STALL_SECONDS` (600 s without build output
aborts that service and retries it once on a fresh BuildKit session; a second
stall fails as `BUILD_STALLED`; the frontend window is
`CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS`, 1800 s). The deployer also prints free memory
and swap before building and on a stall, and names database containers older than their
compose definition (`CLAW_DEPLOY_MIN_BUILD_MEMORY_MB`, warnings only).

Deploy disk clean-up (`scripts/deploy-prod.sh`, owner order 2026-12-14, production stays at about 10-20% of its disk):
after every deployment that built, healthy or failed, once the rollout result is known and any rollback is done, the
deployer runs `docker image prune -f` (dangling images only), bounds the BuildKit cache at 10 GB, logs one
`Docker disk after clean-up: NN% used, NN GB free` line and WARNs above 20%. Never `-a`, never `system prune`, never
volumes, networks or containers; best effort, never the deployment's outcome. The rehearsal asserts each of these
(`tools/__tests__/deploy-prod-e2e.sh`, `deploy-prod.test.mjs`); runbook
[runbook-production-disk-cleanup.md](../11-runbooks/runbook-production-disk-cleanup.md).

Deploy runners (`deploy-production.yml` calls `deploy-attempt.yml`): when the first runner never opens an SSH
connection, a second runner tries once, in the same concurrency group. A runner that reached the server is never
replaced, so the second one never meets a release backup that the first one started
([runbook](../11-runbooks/runbook-deploy-ssh-unreachable.md)). Seen live on release v1.335.0: `First runner` green,
`Second runner` skipped, `Verdict` green. The handover to a second runner has not been seen live.

Deploy release backups (`scripts/deploy-prod.sh`, owner orders 2026-12-14 and 2026-12-15): every release, rebuilding
or not, is backed up before any container is recreated or reloaded, and is aborted when that backup fails; it is backed
up again after the healthy rollout (a failure leaves the run green with a warning annotation). Before 2026-12-15 the
first backup was taken only for a release with a database migration, and before 2026-12-24 a release that rebuilt no
service took none. Rehearsed with a faked
`claw-backup.sh`; details in [PRODUCTION_DEPLOYMENT.md](../PRODUCTION_DEPLOYMENT.md) section 2.2.

Deploy order guard (`scripts/deploy-prod.sh`, ADR-259): the Highlight upload scanner `highlight-clamav` is made healthy
(bounded by `CLAW_DEPLOY_HEALTH_TIMEOUT`) BEFORE any application container is recreated; a scanner that does not come up
fails the deployment with no application container touched and the recorded SHA unchanged. The rehearsal covers a
scanner-only release, a worker-only release, a broad release and an unhealthy scanner.

Second deploy order guard (ADR-262, ADR-264): `file-service` is recreated ALONE and waited for (the same bounded wait) BEFORE
live-service, plugin-service and workspace-service, the callers of its scan route; an unhealthy file-service fails the
deployment with no caller touched. A release without file-service changes nothing. The rehearsal adds a file-service plus
live-service release (call-log order asserted), an unhealthy file-service, a file-service-only release, a release with
file-service absent, and the stale-signature warning. `scripts/prod-required-env.manifest` pins `CLAMAV_ENABLED=true` for
file-service (`tools/__tests__/prod-required-env.test.mjs`).

Third guard (ADR-262): `clamav`, file-service's scanner in the DATABASES compose file, is recreated alone
(`--no-deps --force-recreate`) and waited for BEFORE anything else, only when its own block or `infra/clamav-fileservice`
changed (or an earlier recreate never turned healthy); a failure stops the deployment with nothing else touched. Both
scanners remember an unfinished recreate (`.deploy/*clamav-apply-pending`), which blocks later deployments until healthy;
`CLAW_DEPLOY_SKIP_SCANNER=1` on the server is the emergency way past (scanner steps only, markers kept). No database service can be reached: the static tests
close the list of `compose up` operands, and the rehearsal reads every `up` of every scenario against the real databases
file.

Rollback guard (`scripts/deploy-prod.sh`,
[PRODUCTION_DEPLOYMENT §2.5a](../PRODUCTION_DEPLOYMENT.md#25a-a-failed-deployment-rolls-back)): a deployment that fails
after the build started puts the previous images and containers back and still exits non-zero.
`tools/__tests__/deploy-prod-rollback-e2e.sh` runs the real deployer through a first deployment, a two-service release
with a migration, a scaled service, a failed build, an already broken service and a release that adds a new service (its
containers, absent from the previous compose file, are removed and reported as removed, never as a failed rollback), a
migration whose rows the previous image cannot read (`scripts/rollback`), and a release that adds a worker and an internal
network to running services, broken and repaired; the `deploy-rehearsal` job runs it
against a fake daemon, and `CLAW_DEPLOY_DOCKER_REHEARSAL=1 npm run knowledge:test:rehearsal` also runs it against a
real one.

Deploy paths: `scripts/deploy*`, `tools/release/**`, `tools/__tests__/deploy-prod*`,
`docker/**`, `.github/workflows/deploy-production.yml`.

### Advisory jobs (do not block the release)

The `policy` job is advisory at its caller in `ci.yml` (`continue-on-error:
true`) and excluded from `ci-success.needs`. The independent `ai-native-os.yml`
workflow also runs on pushes and pull requests but cannot affect the `CI`
workflow conclusion. `osv-scan` is advisory the same way. Failures stay visible;
fix them promptly: no scanner stays red ([rules/69](../../rules/69-security-pass-on-every-change.md)). Workflow-shape
tests in `tools/__tests__/ai-native-workflow.test.mjs` lock these rules.

### Service start check (advisory)

`start-check.yml` builds a service's production image and starts it with `tools/qa/start-service-image.mjs` (rules/44
section 7): the only check that runs the module graph, the start-up hooks, the config schema and the migrations of the
real image.

- On a push to main it starts only the services whose own folder changed (Markdown ignored), never every service
  because a shared package moved. The nightly run and a manual run start every `apps/claw-*-service`, the convert worker and the security watchdog. At most 4 at
  once, 30 minutes each.
- It is a separate workflow, so `CI success` does not need it and `release.yml` does not wait for it. A service that
  does not start is a warning annotation and a line in the run summary; the run stays green. Read the warnings.
- Two services need a value the script cannot make up, also by hand:
  `ollama-service --env OLLAMA_BASE_URL=http://not-running.invalid:9` and
  `llamacpp-service --env LLAMACPP_DATA_PATH=/tmp` (in Git Bash set `MSYS2_ARG_CONV_EXCL='*'`). The highlight worker
  cannot be started alone: it needs live-service.
- Read-only token, no repository secret, a certificate made on the runner, stores that live only for the run.

## Security scanning (rules/69)

Every change gets the pass in [skills/secure-every-change.md](../../skills/secure-every-change.md). Where each scan runs:

| Scan                                                          | pre-commit | pre-push                 | CI (`ci.yml`)                         | Weekly (`security-scan.yml`) | By hand                              |
| ------------------------------------------------------------- | ---------- | ------------------------ | ------------------------------------- | ---------------------------- | ------------------------------------ |
| gitleaks                                                      | staged     | the commits being pushed | `secrets`: the commits of the push/PR | the whole history            | working tree; `--history` for all    |
| `npm audit`, every dependency incl. dev                       | -          | high and critical        | `policy`: production only (advisory)  | moderate and above           | `security:check`, `--level=moderate` |
| OSV-Scanner                                                   | -          | -                        | `osv-scan` (advisory)                 | yes                          | when installed                       |
| CodeQL, Trivy                                                 | -          | -                        | `codeql`, `image-scan`                | -                            | -                                    |
| Workflow actions pinned to commit SHAs                        | -          | yes                      | the tooling tests                     | yes                          | `security:check`                     |
| Open GitHub code-scanning, Dependabot, secret-scanning alerts | -          | -                        | -                                     | -                            | `security:check` (needs `gh`)        |

`npm run security:check` prints one `PASS`, `FAIL`, `SKIPPED` or `INFO` line per check and exits 1 on a `FAIL`. A check
that cannot run here (no gitleaks, no network, no `gh`) is `SKIPPED`, never `PASS`; `--strict` makes it fail. Flags:
`--level=moderate`, `--history`, `--outdated`, `--offline`, `--only=<steps>`.

gitleaks must be 8.25.1 or newer locally: an older binary ignores the `[[allowlists]]` blocks of `.gitleaks.toml` and
reports test fixtures as secrets (CI pins 8.30.1). The working-tree scan covers only the files git tracks or would add,
because `gitleaks dir .` over the directory walks node_modules and caches (over four minutes, 8,489 false findings).
The whole-history scans read `tools/security/.gitleaksignore`: reviewed historical findings (the retired admin
password, public identifiers), one commit-specific fingerprint each.

`node tools/security/attack-replay.mjs --target=https://localhost` is a by-hand check, not a CI job: it replays
recorded attack shapes against a local stack and fails when one gets through (ADR-284). It refuses any target that is
not this machine.

## Coverage in CI

Every suite runs with `--coverage` and the floor printed by
`node tools/coverage/thresholds.mjs flags <workspace>`. The floor is the
workspace's declared vitest threshold once the suite meets it, otherwise the
measured coverage that only rises. Policy and the dated path to 92 %:
[rules/22](../../rules/22-testing-and-coverage.md) rule 2.

## Fixing a red job

| Red job                   | Usual cause → fix                                                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint`                    | A new warning above the baseline in a file you changed: fix it (lint-staged would have caught it locally)                                                                        |
| `test` / `coverage-merge` | Coverage under the floor: add tests; never lower the floor or the threshold                                                                                                      |
| `changed-lines-coverage`  | The listed changed lines are not executed by any test: cover them                                                                                                                |
| `policy`, `ai-native-os`  | Visible advisory only; these findings do not block release                                                                                                                       |
| `secrets`                 | A leaked secret: rotate it first, then remove it; a false positive needs a reviewed `.gitleaks.toml` entry                                                                       |
| `codeql`                  | Fix the finding; a reviewed false positive is dismissed in GitHub and listed in `tools/security/codeql-accepted.json`                                                            |
| `osv-scan`                | A new advisory in the lockfile: `npm run security:fix` pins a patched production release; otherwise a reviewed exception with an expiry in `tools/security/audit-allowlist.json` |
| `security-scan.yml`       | Weekly: a secret anywhere in history (rotate it first), or an advisory at moderate. A reviewed historical false positive is a fingerprint in `tools/security/.gitleaksignore`    |
| `knowledge-freshness`     | `npm run knowledge:build && npm run audit`, commit the result                                                                                                                    |
| `knowledge-integrity`     | The listed stale reference, hand-written count, copied section, missing `Docs:` trailer or contradiction — fix the doc ([rules/63](../../rules/63-docs-move-with-code.md))       |

## Catching a red job before the push, and watching it after

Two commands close the gap between "passes here" and "passes on GitHub" ([rules/23](../../rules/23-git-commits-hooks-and-release-gates.md)
rule 8, [skill](../../skills/never-push-a-red-github-check.md)):

- `npm run ci:parity` (`tools/gates/ci-parity.mjs`). A workflow job with no install step (no `./.github/actions/prepare`,
  no `npm ci`) runs on a bare checkout, so a script that imports a dependency fails there while it passes on a developer
  machine and in the Linux receipt, which installs first (the 2026-12 `Deploy rehearsal` failure, `ERR_MODULE_NOT_FOUND`
  `yaml`). The gate parses `.github/workflows/*.yml` (`js-yaml`), takes each such job's plain `npm run <script>`, `npm test`,
  `node <file>` and `npx <bin>` steps, and runs them in a clean `git archive` export of the tree in a fresh temp directory
  outside the repository (no `node_modules`, `CI=true`, minimal environment, the Node major of the job's `setup-node`, the
  job's `timeout-minutes` capped at 10 minutes). Steps with an expression, a secret, a matrix value, a pipeline, docker,
  curl or a multi-line script are listed as skipped in the output; for a multi-line script the `node <file>` entry points it starts are still checked, by walking their static imports for any package that a bare checkout cannot resolve (the 2026-12 `Calculate affected matrix` failure, `js-yaml`: a tool loaded by a no-install job must import packages lazily). `--changed` (pre-push) runs only steps the diff
  against the base can affect; `--all` is for `gates:receipt`; a pass is cached by tree in `.ai/local/ci-parity-receipt.json`.
- `npm run ci:watch -- --sha <sha>` (`tools/gates/ci-watch.mjs`). After the push it polls `gh run list --commit <sha>` until
  every run has completed, prints one line per run and job as it changes, and exits 0 only when all are success or skipped,
  1 with the failing job, the first failing step and the last 40 log lines (tokens scrubbed), 2 when `gh` is unavailable,
  4 after the 40-minute cap. A re-run counts by its latest attempt. `--with-release` also watches the release and deploy
  runs for 10 minutes after CI is green.

## Slices

Work lands as small one-concern slices ([rules/77](../../rules/77-work-lands-in-small-slices.md),
[ADR-294](../13-adr/adr-294-work-lands-in-small-slices-with-a-ledger.md)): a short-lived local branch `slice/<name>`
that the lead pushes straight to `main`, with no pull request (owner order, 2026-12-17). `ci.yml` then runs on `main`, and `CI success` must be
green before the next push: CI on `main` cancels an older run, so a push too early leaves the earlier commit without a result. The
`Changed-lines coverage` job runs only on pull requests, so it is run locally before the push.
**Status (owner approved 2026-12-12):** on: the `slice` label, repository auto-merge, delete branch on merge, and the deploy
hold: `release.yml` skips its `deploy` job while the repository variable `CLAW_DEPLOY_HOLD` (set by `npm run slice:hold`) is non-empty, so
clear it and dispatch `deploy-production` once for the wave. The tunables ratchet (`npm run tunables:check`, rule 76) is a step of the
`policy` job. **Not on:** branch protection on `main` (required `ci-success`), because the release bot pushes with the built-in token
and would be blocked. A push to `main` that passes `CI success` still releases and deploys.

## Adding a new workspace

`tools/affected` discovers workspaces from the root `package.json`, so a new
workspace joins every matrix automatically. Give it a vitest config with
`coverage.thresholds`, then run `node tools/coverage/thresholds.mjs sync` (records
the declared values) and, after `npm run coverage:measure -- <name>`,
`npm run coverage:raise-floors`.
A workspace with source and no spec fails `knowledge:verify`.

A new **service** adds more than a workspace (compose, nginx, TLS, installers, the
production `.env` manifest, health): the whole list is
[skills/add-a-new-service.md](../../skills/add-a-new-service.md).

## Node.js version and security floor (ADR-330, ADR-196)

`tools/__tests__/node-runtime-floor.test.mjs` runs with the tools tests. It fails when a tracked Dockerfile, compose file,
workflow, script or config file names its own Node version (`nvm install <number>` included; documentation, tests and
`src/` are not read), when a compose service builds a Node image without the `node-runtime`
`extends`, when a node stage has no guard, when `engines` differs from the generated range, or when the production build
drops `--pull`. A new service is covered without editing the test. A version change builds and scans every production
image (above), and CI's image scan passes
`--build-arg NODE_VERSION=$(cat .nvmrc)`, and the weekly `security-scan.yml` run fails when a newer security release of the
same major exists.

## Lighthouse report artifacts (2026-10-27)

The Lighthouse audit job uploads `apps/claw-frontend/.lighthouseci` with `include-hidden-files: true`
(a hidden directory is skipped by default, so a failed run used to keep no report). Download the
`lighthouse-reports-<shard>` artifact of a failed run to read the failing audit; the diagnosis recipe is in
[lighthouse-ci.md](../09-testing/lighthouse-ci.md).

The Lighthouse **build** step sets `CLAW_DEV_API_PROXY_TARGET=http://127.0.0.1:4901` (since 2026-12-11), so
the browser calls of the audited Thread article reach the job's fixture. It applies to this build only.

## Local and CI cannot drift (ADR-202)

`tools/gates/registry.mjs` claims every job of every workflow (and every `policy` step) with its local enforcement point and its auto-fix, or the reason a human must decide. `tools/__tests__/gate-registry.test.mjs` fails when a job is added without an entry. Plain `git commit` / `git push` repair format, generated files, ratchet baselines and dependency pins; QA evidence, the `Docs:` trailer, secrets and failing tests stay human decisions.

file-service lint also checks filesystem paths in the 7-Zip utility and the archive repack manager (ADR-312, 2026-12-22).

## Automated change diagnostics

The required commit-quality job checks the PR commit range for documentation and QA
evidence and the proposed merged tree for the inventory, knowledge and workspace
versions, dependency records and test environment. A skipped or failed job fails CI
success. On a push to main three of its checks only warn: the `Docs:` line, the audit
snapshot and knowledge integrity. A commit on main cannot be edited, and a missing line
says nothing about the product, so it must not stop a release (owner decision 2026-12-25;
a squash merge had dropped the line and turned main red). The same three still fail a
pull request, where they can be fixed. QA evidence and workspace pins fail in both.

Since 2026-12-25 the same job also checks, on a pull request only, the message a squash merge would
write. Before: only the branch's commits were checked, so a pull request could pass and still put a
commit without a `Docs:` line on `main`. After: the title and body are read live from GitHub (job
permission `pull-requests: read`) and judged as one commit over the pull request's files; a pins-only
upgrade has its line derived. Limits: the text typed into the merge box is not seen, the repository
must be set to use the pull request title and body as the squash message for the two to match, and a
body edited after a green run is not re-checked until the job runs again. Version-only declarations follow [rule 63](../../rules/63-docs-move-with-code.md).
The release and dependency repair workflows validate their generated commit before
publishing it, including dependency direction. The parent CI run covers the release
source. A generated commit does not start another release cycle.

Production and development bumps have separate groups. XML parser and compiler
migrations stay outside routine groups. A stale lock or incompatible peer still blocks
the change. Review the relevant root overrides and workspace constraints before
regenerating the lock and running a clean install.

After the feedback workflow lands on the default branch, completed CI, AI, Lighthouse
and research PR runs can update one comment per workflow. The reporter checks the
repository, branch, open PR and exact revision. It reads job metadata and selected
diagnostics without checking out PR code or executing artifacts. A later passing run
updates the same comment. An initial pass stays quiet. Code and merge decisions stay
with the reviewer. No bot identity grants a check exemption.
