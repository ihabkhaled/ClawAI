# ADR-274: A security watchdog service exists, with auto-action off and retention of 90 days plus one offsite copy

- Status: Accepted (2026-12-05, owner brief "police dog / control room for the server"). In
  development — most watchers are still being built in parallel; this ADR covers the service's
  existence, its data-retention rule, and the safety defaults that hold regardless of which
  watcher lands first. See the per-watcher follow-up ADRs for anything domain-specific.
- Rules: [rule 65](../../rules/65-akinator-runs-on-every-change.md),
  [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md).
- Context doc: [`docs/security/incident-2026-11-27-open-ports-and-signup-farm.md`](../security/incident-2026-11-27-open-ports-and-signup-farm.md).
- QA: pending — no QA evidence record yet; the service has no deployed watcher. Each watcher adds
  its own evidence record before it ships.
- Code: `apps/claw-security-watchdog/` (shared skeleton: `src/shared/*`, `src/main.ts`; this ADR's
  own code: `src/retention/*`).

## Context

On 2026-11-27 every database port on the production host (Postgres, Redis, Mongo, RabbitMQ,
ClamAV) was reachable from the internet, Redis had no password, and a sign-up bot farm ran
undetected for two days. All of that was found by manual inspection after the fact, not by
anything running on the host. The owner asked for a standing "police dog": a service that watches
logs, network traffic, nginx, containers, MCP, the three databases, certs and known
vulnerabilities continuously, runs AI models to verify a suspicious event before alerting (to kill
false alarms), and can auto-act on a clear-cut case — all of it able to watch and protect itself,
since a watchdog that can be silenced is worse than none.

This ADR exists because three decisions apply to the whole service regardless of which watcher
domain is being built: where its data lives, how long it is kept, and what it is never allowed to
do by default.

## Decision

1. **Its own service, its own database, never shared.** `claw-security-watchdog` is a new
   `apps/claw-*` workspace with its own MongoDB (`claw_security_watchdog`), its own generated
   password, and no `@claw/shared-*` dependency on another service's data. It is never bound to a
   public port — not the service itself, not its Mongo. See the service's own
   `docs/08-runtime-devops` infra entry for exactly how that is enforced in Docker and nginx.
2. **No DI container, one shared skeleton.** Unlike every other `apps/claw-*-service`, this is not
   NestJS: `src/main.ts` globs `src/watchers/<domain>/index.ts` directories and calls each one's
   `start()`. This lets ~14 subsystem watchers (log, network, nginx, containers, MCP, three
   database watchers, certs, vulnerabilities, the dashboard/alerting, auto-action, self-protection,
   sandboxed reproduction, retention) land in parallel without touching a shared router or module
   file.
3. **Auto-action defaults to off, hard-coded.** `WATCHDOG_AUTO_ACTION_ENABLED` (`src/shared/feature-flags.ts`)
   is `false` unless the env var is the literal string `"true"`. Every watcher that can take a real
   remediation step (stop a container, ban an IP, rotate a credential, …) must check this flag
   immediately before acting. This service reads production logs, traffic and database metadata
   and asks AI models to judge it; until there's an admin-facing approval flow and this has been
   proven safe in dry-run, a false "confirmed-threat" verdict must never be able to touch anything.
4. **Logs and findings are kept 90 days, archived offsite before they are ever deleted.** The owner
   brief said "logs kept 90 days + one offsite immutable copy" without specifying a provider. A
   scheduled job (`src/retention/`) reads `watchdog_events`, `watchdog_findings` and
   `watchdog_actions`, and for records older than `WATCHDOG_RETENTION_DAYS` (default 90): archives
   them in a batch through a pluggable `OffsiteArchiver` interface, and only deletes that exact
   batch once the archiver confirms the write. A batch whose archive write fails or throws is never
   deleted — the job aborts that collection's pass for the run and the same records are picked up
   again next time, because nothing about them changed. This mirrors rule 73's "a scanner that is
   down or unsure refuses" reasoning: an archive sink that isn't sure must never let a delete
   proceed.
5. **The offsite sink is pluggable, not a cloud-provider dependency.** `OffsiteArchiver` is one
   method (`archiveBatch`). The shipped default, `LocalFilesystemOffsiteArchiver`, writes a
   gzip-compressed, create-only JSONL batch file per collection under
   `WATCHDOG_OFFSITE_ARCHIVE_PATH`. It is explicitly documented as **not** an offsite copy — it is
   the safe default for dev/test and for a fresh install before the operator has chosen a target.
   Production must either point that path at storage that is itself synced off this host (a
   mounted bucket, an rsync/second-host target), or supply a different `OffsiteArchiver`
   implementation (S3, GCS, Backblaze B2, …) — see the service's `docs/08-runtime-devops` entry and
   setup runbook for exact steps. No specific provider is chosen here on purpose: the owner brief
   asked for "an offsite immutable copy", not a named vendor, and locking this to one provider
   would make a later switch a code change instead of a config change.
6. **The retention job is framework- and persistence-agnostic in its core logic.** `runRetentionJob`
   (`src/retention/retention-job.ts`) depends only on a `RetentionRepository` interface
   (`findOlderThan` / `deleteByIds`) and `OffsiteArchiver`, both injected. The real Mongo-backed
   repositories (`src/retention/mongo-retention-repository.ts`) adapt each collection's actual
   timestamp field (`detectedAt` for events/findings, `decidedAt` for actions, per
   `src/auto-action/types.ts` and `watchdog-actions-repository.ts`) into one generic shape. This is
   what makes "nothing is ever deleted before it is archived" a property the unit tests can prove
   with fakes, not something that can only be checked by hand against a live Mongo instance.
7. **Self-protection against a second server is out of scope here.** The owner corrected an earlier
   design pass: no second server for a file-integrity cross-check. The approved substitute (a
   tamper-evident hash chain checked by this service's own external heartbeat endpoint) is
   `src/self-protection/`'s decision, not this one — mentioned here only so retention's deletes are
   understood not to break it: the hash chain keeps its own copy of each chained record's payload
   in `watchdog_log_chain`, so pruning `watchdog_events`/`watchdog_actions` after 90 days does not
   remove anything the chain still needs to verify itself.

## Consequences

- A new Mongo deployment, password and volume join the install/production checklists, same as any
  other service with its own database.
- Nothing is ever lost silently: a Mongo document is either present in its live collection, or it
  exists (gzip JSONL, sha256-checksummed) under the offsite archive path, until an operator decides
  otherwise. There is no third state.
- The local-filesystem default means a fresh install is "retention-correct" (nothing is deleted
  unarchived) but not yet "offsite-correct" (the archive lives on the same disk as the live data)
  until an operator configures a real offsite target. This is called out in three places (the
  class doc comment, the README, and the setup runbook) so it is never missed quietly.
- `watchdog_log_chain` (self-protection's own collection) has no retention policy of its own yet —
  an open item for whoever lands that module, not resolved by this ADR.
- Every watcher that can act must still write its own ADR (or extend this one) covering what,
  specifically, `proposedAction` can mean for its domain — this ADR sets the default, not an
  exhaustive catalog.

## Alternatives rejected

- **Hard-coding a cloud provider (S3/GCS) as the only offsite target.** Rejected: the owner brief
  named no vendor, this host may move providers, and a pluggable interface costs nothing extra now.
- **Deleting directly on a TTL index (Mongo `expireAfterSeconds`).** Rejected outright: a TTL index
  deletes with no hook to archive first, which is exactly the "delete without a confirmed archive
  write" failure mode this ADR exists to prevent.
- **Relying on the hash chain's own storage as the "offsite" copy.** Rejected: the hash chain lives
  in the same Mongo deployment, on the same host, so it protects against tampering, not against
  losing the host entirely.

## Amendment 2026-12-06 — the admin dashboard is reachable, through one nginx path

The owner ruled that the admin dashboard (`/admin/security/watchdog`) must reach the service. Decision 1's "no
route" stays true for everything except one path:

- nginx routes `/api/v1/admin/watchdog/*` to `security-watchdog:4100` and rewrites it to `/api/admin/watchdog/*`
  (`infra/nginx/locations.conf`, with the shared per-address budgets). Alerts, acknowledge, heartbeats and actions
  are the only endpoints behind it.
- The service verifies the admin JWT itself (signature, issuer, audience, expiry, `ADMIN` role) on every call and
  answers 401 or 403 otherwise. Nginx adds no trust of its own.
- A signature is not a live session. After the local JWT check, every one of the four routes asks auth-service
  `GET /api/v1/internal/sessions/:id/state` (service token, never routed by nginx) and refuses a revoked session
  (401 `SESSION_REVOKED`), a token minted with a pending password change that was not satisfied (403
  `PASSWORD_CHANGE_REQUIRED`) and an unanswerable check (503 `SESSION_CHECK_UNAVAILABLE`). This is the same pair of
  facts every other service's `SessionRevocationGuard` reads from Redis; the watchdog has no Redis access and gets
  none (least privilege), and unlike that guard it fails closed. Added after an automated security review found a
  logged-out admin token worked until it expired. The watchdog container also needs `NODE_EXTRA_CA_CERTS` to trust
  auth-service's TLS certificate; it had been missing, so the settings lookups would have failed in production too.
- `GET /health/heartbeat`, `/watchdog/admin/*`, the service's Mongo and its port stay unrouted and unpublished. A
  guard test (`tools/__tests__/watchdog-admin-route-only.test.mjs`) fails if any other path or a host port appears.
- The route is not in `nginx.distributed.conf.template`: the watchdog does not run in the distributed (Vercel origin)
  mode.

Rejected: routing through auth-service (a new proxy hop and a second place that must stay in step with the service's
own admin check) and publishing the port (exposes the heartbeat and settings surfaces too).

## Amendment 2026-12-06: events become alerts, and watchers report idle vs silenced

- Events become alerts without AI. `watchdog_events` rows of severity `suspicious` or `confirmed-threat` are folded into ONE alert per (domain, source, summary) (`dedupeKey`, `occurrenceCount`, `firstSeenAt`, `lastSeenAt`, `lastEventId`). Rows written before this change lack those fields and stay valid.
- Alert statuses: `stored` (kept, no email sent because email is off) and `email-failed` (the send threw) join `pending`, `emailed`, `digesting`, `digested`. Only `emailed` and `digested` mean a message left.
- Idle is not silenced. A watcher that is alive but has no input reports `idle` with a reason (`input-missing:<name>`, `source-not-configured`, ...). `silenced` means it stopped reporting (or never did after the startup grace) and is the tamper signal.
- `GET /health/heartbeat` and the dashboard read the one process registry (`getWatcherHeartbeatRegistry()`), never a private copy.
- The nginx watcher reads its inputs (access log, committed config, certificate) read-only from mounted files and reports on every pass.
