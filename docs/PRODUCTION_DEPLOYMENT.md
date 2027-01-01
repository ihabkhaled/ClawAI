# Production Deployment

> Automatic CI/CD to the GoDaddy VPS, and the automatic release that runs
> alongside it. No credentials or hostnames appear below — see the GitHub
> `production` environment's secrets.

---

## 1. Architecture

```
git push main
     │
     ▼
CI (.github/workflows/ci.yml)
     │ conclusion: success
     ▼
 ┌─────────────────────────────┐   ┌───────────────────────────┐
 │ deploy-production.yml       │   │ release.yml                │
 │ (environment: production)   │   │                             │
 │                              │   │                             │
 │ SSH → deploy user → /srv/clawai│ bump version → tag → publish │
 │ scripts/deploy-prod.sh <sha>│   │ GitHub Release              │
 └─────────────────────────────┘   └───────────────────────────┘
```

Both workflows trigger on the same signal —
`workflow_run: { workflows: [CI], types: [completed] }`, filtered to
`conclusion == success`, `event == push`, `head_branch == main` — and run
independently in parallel. **A published release does not by itself mean that
version is live in production.** Deployment and release are two separate
facts; check `.deploy/deployed-sha` on the VPS (§5) for what is actually
running.

Neither workflow ever fires for a pull request or for `develop`.

## 2. Production deployment

### 2.1 What gets deployed

`deploy-production.yml` SSHes to the VPS as the `deploy` user (secrets
`PROD_HOST`, `PROD_USER`, `PROD_PORT`, `PROD_SSH_PRIVATE_KEY`,
`PROD_SSH_KNOWN_HOSTS` — no `StrictHostKeyChecking=no`) and runs:

```bash
cd /srv/clawai && bash ./scripts/deploy-prod.sh <github.event.workflow_run.head_sha>
```

`head_sha` is the exact commit CI just tested — never whatever `origin/main`
happens to be by the time the SSH session runs.

The SSH step lives in `deploy-attempt.yml`. If one GitHub runner never connects,
a second, fresh runner tries once; a deploy that already reached the server is
never started again. See
[runbook-deploy-ssh-unreachable.md](11-runbooks/runbook-deploy-ssh-unreachable.md).

### 2.2 What `scripts/deploy-prod.sh` does

1. Validates the argument is a commit SHA.
2. Takes a deploy lock (`flock` on `.deploy/deploy.lock`, or a `mkdir`-based
   fallback) — two deployments never run against the VPS at once. Waiting is
   never silent: a progress line naming the current holder is printed every
   `CLAW_DEPLOY_LOCK_HEARTBEAT` seconds (default 15) until
   `CLAW_DEPLOY_LOCK_WAIT` runs out. Under CI the deployment also arms an
   orphan guard (`CLAW_DEPLOY_ORPHAN_GUARD=1`) that aborts it if the SSH
   session that started it disappears, so a dropped connection can never leave
   a deployment holding the lock.
3. Validates `/srv/clawai`, `.env`, and that Docker/Compose v2 are reachable.
4. Refuses to proceed if the checkout has uncommitted changes to **tracked**
   files (`git status --porcelain --untracked-files=no`). Untracked host state
   — `.env`, `certs/`, `.deploy/`, `infra/nginx/public-tls/*.conf` — is never
   touched and never counted as "dirty".
5. Fetches the exact target commit from `origin` (never `git pull`).
6. Reads the previously deployed SHA from `.deploy/deployed-sha` (§5). None
   found → **first deployment** (§2.4).
7. Refuses to deploy a commit _older_ than what's currently deployed unless
   `CLAW_DEPLOY_ALLOW_ROLLBACK=1` is set (§7).
8. Diffs `old_sha..new_sha`, maps changed files to Docker Compose services
   using `docker/docker-compose.prod.services.yml` **as committed at the
   target commit** (§2.3), checks out the target commit
   (`git checkout --detach`, then asserts `HEAD == target`), builds only the
   affected services with at most two concurrent image builds. A failed build
   is retried at most twice, with bounded backoff, only when its output proves
   a transient registry/network failure such as `ECONNRESET`, `ETIMEDOUT`, or
   temporary DNS failure. Deterministic failures are never retried. The script then recreates
   only those containers
   (`up -d --no-deps --no-build`, never `--remove-orphans`).
   8b. For a **scaled** service (chat-service, 4 replicas) each replica is replaced
   one at a time, and the rollout waits for **the replica it just created**,
   not for the service as a whole. Mid-rollout the untouched replicas are still
   running the OLD image, so a whole-service wait let a not-yet-replaced broken
   replica abort the deploy — which deadlocked the one situation a deploy
   exists to resolve, since production could then never be repaired by
   deploying the fix. On 2026-09-02 a chat-service rollout failed one second
   after creating a healthy new replica because a surviving old one was
   unhealthy. Nothing is skipped: each replaced replica is proven healthy in
   turn, and the whole service is re-checked once every replica is on the new
   image.

9. Waits for every recreated service's Docker healthcheck to report
   `healthy` (bounded timeout, `CLAW_DEPLOY_HEALTH_TIMEOUT`, default 420s),
   but **fails immediately on a crash loop** — a container whose
   `RestartCount` reaches `CLAW_DEPLOY_CRASH_LOOP_RESTARTS` (default 3) is
   reported with its last 20 log lines instead of being waited out. Docker
   increments that counter only when the main process exited and the restart
   policy restarted it, so a rising count is decisive rather than slow-start
   noise. Without this the rollout could not distinguish the two: a
   crash-looping container with a healthcheck reports health `starting`
   forever and never `unhealthy`, so the 2026-09-02 chat-service rollout spent
   23 minutes to report a failure that was certain within 30 seconds.
10. Only once every affected service is healthy: atomically writes the new
    SHA to `.deploy/deployed-sha`.

A failed build never touches a running container. A failed health check dumps
`docker compose ps` and the last 200 log lines per affected service, **rolls
back to the previous images (§2.5a)**, exits non-zero, and leaves
`.deploy/deployed-sha` unchanged — the workflow run goes red and production
keeps serving the previous commit.

The whole image build is bounded by `CLAW_DEPLOY_BUILD_TIMEOUT` (default
10800s, `timeout --foreground` so the build stays in the deployment's process
group). A build that exceeds it is aborted and never retried: a build that
produces nothing for an hour is wedged, not slow, and retrying it only holds
the deploy lock longer.

`CLAW_DEPLOY_BUILD_STALL_SECONDS` (default 600, whole seconds, minimum 1) is the
early watchdog under that cap: a service build whose output does not grow for
that long is killed and retried exactly once on a fresh BuildKit session (only
the build client process tree is killed; the cache is never pruned). A second
stall fails the deploy as `BUILD_STALLED`. The frontend has its own window,
`CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS` (default 1800), because `next build`
is silent while it compiles.

Before the build, and again on every stall, the deployer prints the host's
available memory and free swap, and warns below
`CLAW_DEPLOY_MIN_BUILD_MEMORY_MB` (default 4096) for the two together. It also
warns, with the command to run, about any database container that is older than
`docker-compose.prod.databases.yml`: the deployment never recreates one. Both are
advice and never stop a deployment. See
[runbook-server-overloaded-by-builds.md](11-runbooks/runbook-server-overloaded-by-builds.md).

Docker Compose build concurrency defaults to `2` so a broad-impact release
cannot start every service image build at once and starve the VPS or its SSH
session. An operator may set the standard Compose variable
`COMPOSE_PARALLEL_LIMIT` to an integer from `1` through `4` for a single deploy;
values outside that safety range are rejected before the build starts.

Docker disk clean-up (owner order 2026-12-14: production stays at about 10-20%
of its disk, cleaned automatically after every deployment, never by hand, never
at the cost of an outage). BuildKit cache is bounded to 10 GB (`docker builder
prune --all --force --max-used-space 10GB`, or `--keep-storage 10GB` on a CLI
without it; capped at 900 s) **before every build**. After a deployment that
built, healthy, rolled back, failed or aborted, `cleanup_docker_disk` runs once
the result is known and any rollback is done: `docker image prune -f` (dangling
images only; Docker keeps one a container uses, `:claw-rollback` and `:latest`
are tagged so never dangling), then the cache bound (images first, they pin
cache records), then one line `Docker disk after clean-up: NN% used, NN GB free`
and a WARNING above 20% used. Every step is best-effort (a failure is logged and
never changes the outcome), time-bounded, and keeps the SSH channel talking.
It never removes tagged images, containers, networks or volumes. Until
2026-09-25 the cache prune ran only after a healthy rollout (236 GB of cache);
until 2026-12-14 images were never removed (265 dangling images held 157 GB and
the 20 GB cache bound left 101 GB). Runbook:
[runbook-production-disk-cleanup.md](11-runbooks/runbook-production-disk-cleanup.md). An unused digest-pinned image (`name:tag@sha256:`) counts as untagged and may be
removed and pulled again by digest.

Release backups (owner orders 2026-12-14 and 2026-12-15): every release is backed up before and after, with
`scripts/backup/claw-backup.sh` ([runbook-backups.md](11-runbooks/runbook-backups.md)). A release is any deployment
that moves the deployed commit or recreates a container, whether or not it rebuilds a service. Deploying the commit
that is already live takes no backup.

| Backup       | When                                                                                                       | Named after | If it fails                                                                      | Why                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| pre-release  | every release, with or without a migration; after the build, before any container is recreated or reloaded | old release | the deployment is aborted, nothing recreated, image tags put back                | a migration is never reversed, and new code writes data from its first second          |
| post-release | every release; after the healthy rollout is recorded, before the disk clean-up                             | new release | the release stays live and green; the log and a warning on the GitHub run say so | a restore point that matches the new schema; failing a healthy release repairs nothing |

Before 2026-12-15 the pre-release run was taken only for a release with a Prisma migration file (or a
first deployment). Before 2026-12-24 a release that rebuilt no service (documents, nginx, the scanner, image-only
containers) took neither.

Each run is bounded by `CLAW_DEPLOY_BACKUP_TIMEOUT` (default 7200 s, the wait for a running nightly backup
included) and prints a "still running" line every 30 s. A host without `/etc/claw-backup` warns (also on the GitHub
run) and deploys. The tool's keys are root-only: a deploy user that is not root needs passwordless `sudo`. Emergency
only, when the backup tool itself is broken: `CLAW_DEPLOY_SKIP_BACKUP=1` on the server takes no backup.
The operator may also enable the daemon's own garbage collection as a second
bound (host change, not made by the script):

```json
// /etc/docker/daemon.json — then `sudo systemctl restart docker`
{ "builder": { "gc": { "enabled": true, "defaultKeepStorage": "10GB" } } }
```

`nice`/`ionice` on the deploy script would not help: the build runs inside
`dockerd`/BuildKit, not in the compose client process. Diagnosis for an
overloaded or full host:
[runbook-server-overloaded-by-builds.md](11-runbooks/runbook-server-overloaded-by-builds.md).

### 2.6 Frontend maintenance response

The frontend catch-all intercepts upstream 502, 503, and 504 responses and
returns `/etc/nginx/claw/public-tls/maintenance.html` as HTTP 503 with
`Retry-After: 60` and `Cache-Control: no-store`. The self-contained page is
tracked in the repository and arrives through the existing read-only nginx
mount, so a validated `nginx -s reload` activates it without recreating the
proxy. API routes are not intercepted and preserve their original status and
response bodies.

### 2.7 Deployment visibility

After the server resolves the exact target commit, `deploy-prod.sh` atomically
maintains `.deploy/status.json`. The secret-free document reports the target and
previous/deployed SHAs, application version, selected services, current phase,
current health-check service, timestamps, workflow link, and a bounded failure
code. Running phases are `preparing`, `planning`, `building`, `deploying`,
`reloading_nginx`, `verifying`, and `finalizing`; terminal states are
`completed` and `failed`. Verification refreshes the timestamp for each service,
so a broad rollout remains visibly active while its health checks finish.

The production GitHub Actions job captures that document after either success or
failure and always publishes a concise run summary with the production URL. If
SSH is unavailable, the summary still reports the target and workflow outcome
while marking server fields unavailable. `.deploy/` is host-owned ignored state;
the deployer never commits or removes it.

The immutable seeded super admin can also inspect the same validated state at
`/<locale>/admin/deployment`. The page polls every five seconds while a rollout
is running, slows to 30 seconds for terminal states, and warns when a running
deployment has not reported progress for 30 minutes. Ordinary admins cannot see
the navigation item or access the API.

### 2.8 Deployment control from the admin page

The same page drives production, not just watches it. Every control is
super-admin only and ends in the same `deploy-production` workflow an automatic
release dispatches — there is no second deployment path.

| Control                | What it does                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| Automatic deployment   | Pauses or resumes the automatic lane by writing `.deploy/automation.json`                 |
| Deploy latest          | Dispatches the workflow against `GITHUB_DEPLOY_REF` (normally `main`)                     |
| Re-deploy current      | Dispatches the commit already recorded as live — the recovery re-run                      |
| Deploy an exact commit | Dispatches one 40-character SHA an operator typed — rollback, or pinning a known-good run |
| Clear stuck rollout    | Rewrites a rollout that stopped reporting as `failed` so the next dispatch is not blocked |

### Credentials

Manual dispatch needs a GitHub token, a repository and a ref. They are
configured **from the deployment page itself** and stored in auth-service's
database, with the token encrypted using `ENCRYPTION_KEY`. No endpoint ever
returns the token; the page shows only its last four characters, which is
enough to tell which token is installed and not enough to use it.

The `GITHUB_DEPLOY_TOKEN` / `GITHUB_DEPLOY_REPOSITORY` / `GITHUB_DEPLOY_REF`
environment variables remain a **fallback**. A stored row always wins; the
environment is what keeps an existing box working and lets a fresh one be
provisioned from `.env` alone. The page labels which of the two is in effect.

A partial set does not half-enable the lane, and neither does a broken stored
row: if the repository or ref no longer validates, or the token will not
decrypt (usually because `ENCRYPTION_KEY` was rotated without re-saving), the
page marks the credentials unusable and hides the controls rather than offering
a button that can only fail.

The automatic-deploy switch works either way, because it is a file on the box
rather than a GitHub call.

#### Creating the token

1. GitHub → your avatar → **Settings** → **Developer settings** →
   **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Resource owner**: the account or organisation that owns this repository.
3. **Repository access**: _Only select repositories_ → this repository alone.
4. **Permissions** → _Repository permissions_ → **Actions: Read and write**.
   Leave every other permission at _No access_. Read and write is the minimum:
   write dispatches the workflow, read powers the live progress panel.
5. Set an expiry you will actually renew, generate, and copy the
   `github_pat_…` value — GitHub shows it once.
6. Paste it into **Add credentials** on `/<locale>/admin/deployment`, with the
   repository as `owner/repo` and the branch you deploy from (normally `main`).

A classic PAT with the `workflow` scope also works, but grants far more than
this needs; prefer the fine-grained token.

### 2.9 Live progress and diagnosing a stuck build

The page reads the deployment workflow straight from the GitHub Actions API and
renders the run, its jobs and every step, with the step executing right now
highlighted and each finished step marked passed or failed. When a step fails,
the page names the **first** failed step — later ones usually fail as a
consequence — and links directly to that job's log.

It reads **both** deployment lanes. An automatic rollout is the `deploy / …`
job inside a `release.yml` run (release calls `deploy-production.yml` as a
reusable workflow), so it never appears in `deploy-production.yml`'s own run
list — that list holds only manual dispatches. Until 2026-09-25 the panel read
only that list and stayed pinned on the last manual run. Now a queued or
running rollout wins, otherwise the newest; release runs that deployed nothing
(skipped, or no release cut) are passed over within three job reads. For a
release run only its deploy jobs are shown, and the panel labels the lane
(automatic release / manual deploy) and the triggering commit's title.

This is deliberately independent of `.deploy/status.json`. The two disagree in
exactly the case that is hardest to diagnose: the workflow has already failed
while the box still reports `running`. The page detects that combination and
says so, rather than leaving a rollout that looks alive but is not.

The troubleshooting panel appears only when something is actually wrong, and
gives ordered steps for the situation:

| Situation                                                   | What it means                                                                 |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Workflow ended without success, box still reports `running` | The rollout was abandoned mid-flight. Production still serves the old version |
| Reported `running`, silent for over 30 minutes              | Wedged, or its connection died                                                |
| Last rollout failed, nothing running                        | Production still serves the old version; nothing was half-applied             |
| No usable credentials                                       | The page can only watch                                                       |

The advice always reads the failing log before re-running anything: a re-deploy
that has not been explained is just the same failure again.

Two guards keep an operator from racing the pipeline. A dispatch is refused
while a rollout is still reporting (HTTP 409, `DEPLOYMENT_ALREADY_RUNNING`);
once a rollout has gone quiet past the 30-minute stale window it no longer
blocks, which is exactly the stuck case the manual lane exists to recover.
Clearing a stuck rollout only rewrites `status.json` with
`failureCode: DEPLOYMENT_RESET` — it does not cancel a workflow, roll anything
back, or change the recorded deployed SHA. If the rollout is in fact alive it
overwrites that record on its next phase.

`CLAW_DEPLOY_TRIGGER` carries the lane down to the box: `auto` (what
`release.yml` passes) obeys the pause switch and exits 0 without touching
production while it is off; `manual` always proceeds, so pausing the automatic
lane can never lock an operator out. Anything unreadable, absent or
unrecognised in `automation.json` leaves the lane on — a pause has to be an
explicit, well-formed statement.

`.deploy` is mounted read-write into auth-service for these two writes only.
`deployed-sha` and `history.log` stay owned by `deploy-prod.sh`.

Terminal success and failure email uses the existing contact-mail settings. Set
`CONTACT_EMAIL_ENABLED=true`, `CONTACT_EMAIL_PROVIDER=smtp`,
`CONTACT_EMAIL_TO=<operations recipient>`, and the existing `CONTACT_SMTP_*`
values in the server environment. Delivery is best effort and never changes the
deployment result.

**Never**, under any normal deployment: `docker compose down`, `docker rm`,
`docker volume rm`, `docker system prune`, `--remove-orphans`, `git clean`,
`git reset --hard`, or a reversed Prisma migration. Databases, MongoDB, Redis,
RabbitMQ and ClamAV are a _separate_ compose file
(`docker-compose.prod.databases.yml`) that this script never applies, with one
exception: file-service's scanner, `clamav` (§2.3a). No database container is
ever created, recreated or stopped.

### 2.3 Selective service detection

Changed files are mapped to services using the **production compose file at
the target commit**, not a hardcoded list — a service renamed or removed in
that same commit is handled correctly. Rules, in order:

- A file under `apps/claw-<x>/**` → that service only (the container it maps
  to is looked up from the compose file's `dockerfile:` path, not guessed).
- A file under `packages/<pkg>/**` → every service that transitively depends
  on that package, via `.ai/manifests/workspace-dependency-graph.json` **at
  the target commit**. If that manifest can't be parsed, every application
  service is rebuilt — correctness over build count.
- `infra/nginx/nginx.conf` or `infra/nginx/locations.conf` → nginx config is
  reloaded (`nginx -t` then `nginx -s reload` inside the running container) —
  never rebuilt or recreated, so TLS termination for the whole site never
  blips for a config change.
- `package.json`, `package-lock.json`, `.npmrc`, `.dockerignore`,
  `scripts/docker-entrypoint.prod.sh`, `docker-compose.prod.services.yml`, or
  any `tsconfig*.json` → every application service (these reach every image's
  build context).
- **Except a release-version-only manifest change** ([ADR-123](13-adr/adr-123-release-version-bumps-are-not-deploy-changes.md)).
  Every `chore(release)` commit rewrites `"version"` in ~25 manifests. Any
  `package.json` / `package-lock.json` whose only differences between the
  deployed and target SHA are release versions — the document's own
  `version`, each workspace entry's `version` in the lockfile, and exact
  `@claw/*` pins — is dropped from the plan before mapping. `python3` compares
  the two JSON documents; without it every manifest counts as changed (fail
  safe). The deploy log lists them under _Release-version-only manifest
  changes_. One exception: `apps/claw-frontend/package.json` still rebuilds the
  frontend, because Next inlines its version as `APP_VERSION` (beside the copyright
  notice on every page and at the bottom of the side menu); skipping it would show the previous release
  number. Before 2026-09-25 every release rebuilt all ~20 images; now a
  release rebuilds the frontend plus whatever its feature commits touched.
- `docker-compose.prod.databases.yml`, `docker-compose.prod.ollama*.yml`, or a
  GPU overlay → reported as **manual** (never auto-applied; databases and the
  local-AI runtime are out of scope for this script — see §6). The one
  exception is the `clamav` block of the databases file (§2.3a).
- A file under `infra/clamav-fileservice/**` → `clamav` is recreated (§2.3a).
- A profiled service (`ollama-service`, `llamacpp-service`) is only built when
  `CLAW_LOCAL_AI=true` resolves the same way `scripts/claw.sh` resolves it:
  env var → `.env`'s `CLAW_LOCAL_AI` → off.

#### 2.3a file-service's scanner (`clamav`)

`clamav` is declared in the databases compose file, so before 2026-12-03 its
pinned image and its `clamd.conf` reached production only by hand (ADR-262).
The deployer now recreates **only that service** when the release changed what
it runs: its own block of `docker-compose.prod.databases.yml` (or a top-level
`x-` anchor), compared between the deployed and the target commit with comments
left out, or any file under `infra/clamav-fileservice/`.

- Command: `up -d --no-deps --no-build --force-recreate clamav`. Forced because
  a `clamd.conf` edit changes no compose line. The service name is a literal in
  the script; nothing can make this step name a database.
- Order: after the build, **before everything else**, file-service included, and
  waited for with the same bounded health wait (`CLAW_DEPLOY_HEALTH_TIMEOUT`).
  A release of `clamd.conf` alone builds nothing and still runs it.
- Failure: the deployment fails there, nothing else is recreated, the recorded
  SHA is unchanged, so the next deployment of the same commit tries again.
  Uploads are refused while `clamav` is not healthy
  ([runbook](11-runbooks/runbook-clamav-unreachable.md)).
- An unfinished recreate is remembered in `.deploy/clamav-apply-pending`
  (written before the `up`, removed once healthy): the next deployment recreates
  `clamav` even when the diff against the recorded SHA shows no scanner change
  (a fix by revert, or a redeploy of the recorded SHA).
- **While that marker exists every deployment, an unrelated hotfix included,
  stops at the scanner until it turns healthy.** The Highlight upload scanner
  has the same memory (`.deploy/highlight-clamav-apply-pending`).
  `CLAW_DEPLOY_SKIP_SCANNER=1` (exactly `1`; emergency only, set on the server)
  deploys without any scanner step: it warns, keeps the markers (and writes one
  for a scanner change it skipped), and skips no file-service or application
  health check.
- Not run: on a first deployment (no commit to compare), and for a change of
  another service of that file.
- A deployment always executes the deployer that was on disk when it started,
  so the release that first ships this step does not run it.

`--plan` prints `scanner-recreate: clamav` for a change under
`infra/clamav-fileservice/`; a change of the compose block needs both commits
and is only decided during a deployment.

Inspect a commit's plan without touching git or Docker:

```bash
git diff --name-only <old-sha> <new-sha> | bash scripts/deploy-prod.sh --plan
```

### 2.4 First deployment

No `.deploy/deployed-sha` on disk → every application service is built and
(re)created. Databases, volumes, and all persistent data are untouched — the
databases compose file is never part of this script's scope, first
deployment or not.

### 2.4a A new service on a live server

A service that brings a database or a secret cannot boot on the existing
`/srv/clawai/.env`, and the deploy never starts databases. The required values
are declared one per line in `scripts/prod-required-env.manifest`;
`scripts/ensure-prod-env.sh --env /srv/clawai/.env --check` reports what is
missing without printing a value, and the same script without `--check` appends
what is missing (it never rewrites a value that exists). The database container
is started by hand once. The ordered steps are in
[the runbook](11-runbooks/add-a-service-to-production.md) and the full list of places a
service must be added is [skills/add-a-new-service.md](../skills/add-a-new-service.md).

### 2.5 Health verification

Every affected service must reach Docker's `healthy` status within the
timeout. A service with no declared healthcheck (nginx) must instead report
`running` on two consecutive polls, so a container that starts and immediately
crash-loops is not mistaken for success.

### 2.5a A failed deployment rolls back

`compose build` moves an image's `:latest` tag before any container is
replaced. Until 2026-12-10 nothing put it back, so a failed deployment left the
broken containers running and any later recreate started the broken image
(v1.239.0 kept auth-service down until the next release).

Any failure or abort between the first build and the last health check now
rolls back: a failed build, a scanner or file-service that does not turn
healthy, a failed rolling replica, a failed `up` or nginx reload, an unhealthy
service, a SIGTERM or the orphan guard.

1. **Before the build**, the deployer notes each planned service's containers
   and picks the image to go back to, in this order: the one running healthy;
   the one an earlier deployment kept; the one running although unhealthy; what
   the image name points at. It tags it `<image>:claw-rollback`, so an image
   prune cannot remove it.
2. **Every rebuilt `:latest` is put back** on that image, whether its container
   was replaced or not.
3. **Containers this deployment created are recreated** from it, with the
   previous commit's compose file (written to a temporary
   `.claw-rollback-compose.yml` beside the others and removed afterwards). On a
   scaled service only the new replicas are replaced, one at a time; the others
   never stop serving.
4. **All services of the release go back together**, the healthy ones too, so
   production matches the recorded SHA.
5. **The previous image must be able to read the new rows.** A Prisma 7 client
   refuses a whole query when one row holds an enum value it does not know. So a
   new value lands one release before the first row that uses it (expand, then
   use), and going back one release needs nobody. For going back further, or
   when one release carried both, `scripts/rollback/<migration>.sql` exists (the files named after Prisma 7
   migrations are only for a database Prisma 8 has not signed; a
   guard requires it: `tools/__tests__/rollback-sql.test.mjs`). The deployer
   never runs it. It prints `THE OLDER IMAGE CANNOT READ the rows` with the file's
   name: run it at once, as one transaction, on that service's database
   ([commands](11-runbooks/runbook-convert-worker.md#rollback)). The rows are
   kept in `rolled_back_*` tables and the next release puts them back.
6. Each recreated service is waited for, and the log ends with a **Rollback
   summary**. The exit status stays non-zero.

| Summary line                                    | Meaning                                                                                    | What to do                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `Rolled back to the previous image and healthy` | Those services serve the previous release again                                            | Fix the commit and release again                       |
| `Container never replaced; image tag put back`  | The failure came before their turn                                                         | Nothing                                                |
| `ROLLBACK FAILED, these need a person NOW`      | The previous image did not turn healthy either                                             | Read the logs printed above the summary                |
| `NO PREVIOUS IMAGE (nothing to roll back to)`   | First deployment, or a service this release adds. What was started for it is still running | Fix forward, or stop that container with `docker stop` |
| `Not covered by rollback`                       | Image-only containers, `clamav` and nginx configuration keep what this release gave them   | Check each; the scanners have their own rules (§2.3a)  |
| `DATABASE MIGRATIONS RAN ... NOT reversed`      | A new container applied them; the previous image now runs against the new schema           | Fix forward. Never reverse a migration by hand         |
| `This release carries database migrations`      | The release has migration files but no new container logged applying one                   | Check `prisma.ledger` before assuming nothing changed  |
| `THE OLDER IMAGE CANNOT READ the rows`          | The way back goes past the release that added the value, so that image fails on the rows   | Run the `scripts/rollback` file it names, at once      |

A migration that failed half way can stop the previous image from starting too
(the migration step refuses a database it cannot bring up to date). That shows
as `ROLLBACK FAILED` and needs the database fixed by hand
([database recovery](11-runbooks/runbook-database-recovery.md)).

If the SSH session is gone (the orphan guard fired), the rollback output is
appended to `.deploy/rollback.log`.

**What does not roll back.** A `SIGKILL`, a host reboot or a power loss in the
middle of a deployment runs nothing, and `:latest` may point at the new build.
Check before restarting anything, then put a service back by hand:

```bash
docker image inspect --format '{{.Id}}' claw-auth-service:latest claw-auth-service:claw-rollback
docker tag claw-auth-service:claw-rollback claw-auth-service:latest
docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml \
  -f docker/docker-compose.prod.services.yml up -d --no-deps --no-build --force-recreate auth-service
```

The checkout stays on the failed commit after a rollback, so a hand-run
`compose up` there combines the new compose file with the previous images.
And because a deployment runs the deployer that was on disk when it started, the
release that first ships the rollback is not protected by it. The same holds for
every later change of the deployer: land it in a push of its own, before the
release that needs it. A push that changes only `scripts/` moves the checkout
and rebuilds nothing.

### 2.5b The price floor: images that may never run again

Deep research jobs carry the number of their price rule. An image from before the old-image guards does not look at it: it
takes any waiting job and prices it the old way. The deployer therefore refuses such an image
([ADR-346](13-adr/adr-346-the-deployer-refuses-an-image-below-the-price-floor.md)). **`CLAW_DEPLOY_ALLOW_ROLLBACK=1` does not
skip any of it, and nothing else does.**

It covers `auth-service`, `research-service`, `research-worker`, `research-browser` (same image as research) and
`chat-service`. Each of their images declares what it can run:
`LABEL claw.deep-research.price-rules="1"` in the Dockerfile.

| Check              | When                                                     | Refused when                                                                                 |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| The target commit  | before anything moves, every deployment, forward or back | it does not contain `PRICE_FLOOR_COMMIT`, a Dockerfile has no label, or a fence file is gone |
| The rollback image | before the build                                         | the image has no label. The next candidate is taken, else the service has no rollback image  |
| The running images | only when the target declares a rule above 1             | any container of those services, stopped ones too, runs an image without the label           |

One exception, by itself: while the recorded release declares no label (the release that first ships it failed), the
unlabelled images that ran before it are still rollback targets. No release with a newer rule can have run by then.

So after the first labelled release is recorded, **the oldest commit production can go back to is that release**.

| The deployer says                                         | What to do                                                                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `price floor: ... does not contain` or `has no ... label` | Fix forward. To undo one change, revert it in a new commit and release that                                   |
| `price floor: ... would not fence a newer price rule`     | The commit removed a fence file. Put it back; a moved file moves in the script too                            |
| `price floor: ... still run images without`               | Deploy the release before this one first, then this one                                                       |
| `price floor: <image> ... is never rolled back to`        | Information. If the summary then says `NO PREVIOUS IMAGE`, fix forward or `docker stop` the broken containers |

The deployer cannot stop a person who starts an image by hand (`docker tag`, `compose up`, the recovery commands above).
Before doing that for one of these services, check the image; no output means **do not start it**:

```bash
docker image inspect --format '{{index .Config.Labels "claw.deep-research.price-rules"}}' claw-auth-service:claw-rollback
```

**Before a newer price rule is switched on**, run that on the running and the `:claw-rollback` image of `claw-auth-service`,
`claw-research-service` and `claw-chat-service`, and see a rule list on all of them.

## 3. Deployment state

```
/srv/clawai/.deploy/deployed-sha   — last successfully deployed commit (written atomically)
/srv/clawai/.deploy/deploy.lock    — flock target
/srv/clawai/.deploy/history.log    — append-only: timestamp, SHA, services touched
/srv/clawai/.deploy/status.json    — current rollout record (also rewritten by an admin reset)
/srv/clawai/.deploy/automation.json — automatic-deploy switch, written from the admin page
/srv/clawai/.deploy/clamav-apply-pending — present only while a clamav recreate has not turned healthy (§2.3a)
/srv/clawai/.deploy/highlight-clamav-apply-pending — the same for highlight-clamav; both block later deployments (§2.3a)
/srv/clawai/.deploy/rollback.log   — output of a rollback that ran after the SSH session was gone (§2.5a)
```

None of `.deploy/` is committed to the repository.

## 4. Manual deployment

Three ways in, one pipeline. In order of preference:

1. **The admin deployment page** (`/<locale>/admin/deployment`) — see 2.8. This
   is the normal recovery path: it needs no shell access and records the run
   the same way an automatic release does.
2. **The GitHub Actions UI** — run `deploy-production` with an optional exact
   `target_sha`. `trigger_source` defaults to `manual` there, so it ignores the
   automatic-deploy pause switch.
3. **On the box:**

```bash
cd /srv/clawai
bash scripts/deploy-prod.sh <sha>                          # obeys the pause switch
CLAW_DEPLOY_TRIGGER=manual bash scripts/deploy-prod.sh <sha>  # ignores it
```

Same script, same guarantees, whether GitHub Actions or an operator runs it.

## 5. Inspecting deployment logs

- GitHub Actions: the `deploy-production` workflow run's log — the same
  output a manual run would print (changed files, affected services, build,
  health, or the diagnostics dump on failure).
- On the VPS: `cat /srv/clawai/.deploy/history.log` for the timeline, and
  `docker compose --env-file /srv/clawai/.env -p claw -f
/srv/clawai/docker/docker-compose.prod.services.yml logs -f <service>` for a
  specific service.

## 6. Things this automation deliberately does NOT do

- **Databases, local-AI runtime, GPU overlays**: reported as "manual" when
  their compose files change (§2.3); apply with `./scripts/claw.sh --prod
db:up` / `ollama:up` by hand. Automatic deployment must never risk taking a
  database down. (`clamav`, which is a scanner and not a database, is the one
  service of that file it recreates: §2.3a.)
- **Prisma migrations**: `scripts/docker-entrypoint.prod.sh` already runs
  `tools/prisma/migrate-service.mjs` (forward-only) on every container start. The first Prisma 8 release signs
  each existing database once ([runbook](11-runbooks/runbook-prisma-8-migration.md)). This
  automation does not add, remove, or reverse that behavior. A migration must
  stay backward-compatible with the previous release, because the rollback of a
  failed deployment (§2.5a) starts the previous image against the migrated
  database. `apps/<service>/deprecated-prisma7-migrations/` is reference only: never run, edit, add to or ship it
  ([ADR-360](13-adr/adr-360-every-service-runs-on-prisma-8.md)).
- **Nginx restarts**: config changes get a `nginx -s reload`, never a
  container recreate.

## 7. Troubleshooting

**Unhealthy container after a deploy** — the workflow log (or a manual run)
already printed `docker compose ps`, the last 200 log lines for the affected
service and, at the end, the **Rollback summary** (§2.5a). Read that summary
first: it says which services are back on the previous release and which need a
person. `.deploy/deployed-sha` was not updated, so releasing a fix retries
cleanly.

**"dirty working tree"** — a tracked file in `/srv/clawai` was hand-edited on
the server. `git diff` in that directory, decide whether to commit it
upstream or discard it (`git checkout -- <file>`), then re-run.

**Deployments hang, then fail with `client_loop: send disconnect: Broken pipe`
(exit 255)** — the deployment reached the server and then went silent. Two
things cause that, and both are now guarded:

- A `docker compose build` that stops making progress. BuildKit can wedge a
  single `RUN` layer with no output and no worker process left, and compose
  never returns. The build is capped by `CLAW_DEPLOY_BUILD_TIMEOUT` (default
  10800s) and aborted with a named error instead of running forever.
- A deployment waiting on the deploy lock. It now prints a progress line every
  `CLAW_DEPLOY_LOCK_HEARTBEAT` seconds naming the holder, so a queued
  deployment is never mistaken for a dead connection, and the traffic keeps the
  SSH flow from being dropped as idle.

When the connection does die, `CLAW_DEPLOY_ORPHAN_GUARD=1` (set by the
workflow) makes the remote deployment abort itself within
`CLAW_DEPLOY_ORPHAN_GUARD_INTERVAL` seconds, record a failed status, and
release the lock. Every docker invocation also closes the lock descriptor, so
no surviving child can keep the lock held after the deployer exits.

To confirm nothing is stuck on the box:

```bash
ps -eo pid,pgid,etime,cmd | grep -E 'deploy-prod|docker compose|buildx'
lsof /srv/clawai/.deploy/deploy.lock          # no output = the lock is free
cat /srv/clawai/.deploy/status.json
```

A deployment left over from before this guard existed is killed by its process
group — `kill -TERM -<pgid>` — after which the lock is free and a normal re-run
succeeds.

**Emergency rollback** — deploying backwards is refused by default:

```bash
CLAW_DEPLOY_ALLOW_ROLLBACK=1 bash scripts/deploy-prod.sh <older-sha>
```

The older commit must be at or above the price floor (§2.5b).

This does **not** reverse any Prisma migration — only forward-compatible
schema changes can be safely rolled back at the application layer. When the
older image cannot read rows a migration wrote, it prints the
`scripts/rollback/<migration>.sql` file that a person then runs (§2.5a). If the
target commit's schema is incompatible with the newer data already written,
this is a manual database recovery, not something this script can do safely.

## 8. Automatic releases

`release.yml` runs on the same `CI` success signal as deployment. Per push to
`main` it:

1. Bumps `version` in the root `package.json` and every workspace's
   `package.json` (and every internal `@claw/*` version pin) using
   [Conventional Commits](https://www.conventionalcommits.org/) since the
   previous `vX.Y.Z` tag — `feat` → minor, a `!`/`BREAKING CHANGE` → major,
   anything else (including a non-conventional subject) → **patch**. The bump
   is never zero: every push produces a releasable version.
2. Generates release notes grouped by commit type
   (`tools/release/notes.mjs`).
3. Commits (`chore(release): vX.Y.Z [skip ci]`), tags, and pushes to `main`.
4. Publishes a GitHub Release from the pushed tag with the generated notes.

**Loop safety**: GitHub does not start a new `push`-triggered workflow run for
a commit pushed by the workflow's own `GITHUB_TOKEN` — this is a platform
guarantee, not something configured here — so CI never re-runs on the bump
commit. `[skip ci]` in the commit message is a second, explicit guard in case
this workflow is ever reconfigured to push with a personal access token.

**Requires** that branch protection on `main` allows this workflow to push a
commit and a tag directly. If `main` requires a pull request for every write,
add an explicit bypass for the Actions actor in the branch ruleset — a
repository setting, not something this workflow can configure for itself.

**Race handling**: two pushes to `main` close together queue serially
(`concurrency: group: clawai-release`). The push step retries a bounded
number of times, rebasing onto the latest `origin/main` between attempts, so
the common case (linear history) self-heals. If `main` truly diverges faster
than the retries can catch up, the run fails loudly rather than guessing —
nothing was committed or tagged, so the next push's release still starts from
a clean state.

Dry-run the version bump locally without writing anything:

```bash
node tools/release/version.mjs --from <previous-tag> --dry-run
```
