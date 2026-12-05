# Security watchdog service

## Why it exists

On 2026-11-27, every datastore on the production host — Postgres (54xx), Redis (6380, no
password, protected-mode off), MongoDB (27018), RabbitMQ (5672/15672) and ClamAV (3310), plus the
app ports — was reachable from the open internet (`ufw` inactive; Docker publishes on `0.0.0.0` and
bypasses host firewalls unless the compose binding says otherwise). An attacker wrote an SSH public
key into a Redis key (a classic `CONFIG SET dir` attack, which failed only because Redis 7.4 ships
protected configs off by default); a sign-up bot farm ran for two days creating 113 throwaway-email
trial accounts before anyone noticed. Full write-up:
[`docs/security/incident-2026-11-27-open-ports-and-signup-farm.md`](../../security/incident-2026-11-27-open-ports-and-signup-farm.md).

Everything about that incident was found by manual inspection, after the fact. Nothing on the host
was watching for it while it happened. The owner asked for a standing "police dog" — a service
that watches logs, network traffic, nginx, containers, MCP, the Postgres/Redis/Mongo databases,
certs and known vulnerabilities continuously; uses 3-5 AI models to try to safely verify a
suspicious event (reproduce it in an isolated sandbox) before ever alerting, to kill false alarms;
alerts the admin by dashboard and email with an AI-written explanation; and can auto-act on a
clear-cut case. The full owner brief and design Q&A live in
`memory/project_security_watchdog_service_2026_12_05.md` (agent-memory, not a repo file).

## What it is

`apps/claw-security-watchdog` — a new, independent backend workspace with its own MongoDB
(`claw_security_watchdog`), never shared with another service, never reachable from outside the
host at any layer (no nginx route exists for it, and none ever should — see
[nginx-reference.md, "Never-exposed services"](../../08-runtime-devops/nginx-reference.md#never-exposed-services-security-watchdog)).
Unlike every other `apps/claw-*-service`, it has no NestJS DI container: each subsystem (log
watching, network, nginx, containers, MCP, the three database watchers, cert expiry, vulnerability
scanning, the AI-analysis pipeline, the dashboard/email alerting, auto-action, self-protection,
sandboxed reproduction, retention) is a plain module under `src/watchers/<domain>/index.ts`
exporting `start()`, dynamically loaded by `src/main.ts` — chosen specifically so ~14 subsystems
could be built in parallel without a shared router file becoming a merge bottleneck.

Decision record: [ADR-274](../../13-adr/adr-274-security-watchdog-service-exists.md). Infra shape:
[security-watchdog-infra.md](../../08-runtime-devops/security-watchdog-infra.md). Setup:
[runbook-security-watchdog-setup.md](../../11-runbooks/runbook-security-watchdog-setup.md).

## Status (2026-12-05): code complete, not yet deployed

- **Built and unit-tested:** the shared skeleton (`src/shared/event-bus.ts`, `mongo-client.ts`,
  `feature-flags.ts`, `logger.ts`), `src/main.ts`'s glob-and-start loader, the retention module
  (`src/retention/` — 90-day retention with an offsite archive confirmed before any delete, see
  ADR-274), all eight per-domain watchers (`src/watchers/{log,network,nginx,container,mcp,
db-postgres,db-redis-mongo,cert-vuln}/`), the AI-analysis pipeline (`src/ai-analysis/`), the
  dashboard/email alerting module (`src/alerting/`), the whitelisted confidence-guarded
  auto-action path (`src/auto-action/`), the isolated-sandbox reproduction module
  (`src/sandbox/`), and self-protection (`src/self-protection/`) including its
  `GET /health/heartbeat` endpoint — mounted, with self-protection, behind self-throttling and
  self-fail2ban rather than a bearer token, since the design calls for a free _external_ uptime
  checker to poll it.
- **One combined HTTP server:** `src/http/server.ts` mounts the heartbeat endpoint, the alerting
  admin routes (`/api/admin/watchdog/alerts*`) and the admin-settings admin routes
  (`/watchdog/admin/*`) on one socket (`WATCHDOG_ALERTING_HTTP_PORT`, default 4100). The two admin
  route groups require the ADMIN role (admin-settings also checks the finer-grained
  `ADMIN_SECURITY_WATCHDOG_MANAGE` permission via entitlements); the heartbeat route is
  intentionally unauthenticated. The admin dashboard that calls the alerting/admin-settings routes
  lives in the frontend (`apps/claw-frontend/src/app/(portal)/admin/security/watchdog/`).
- **Not started:** the Docker Compose / nginx / TLS / health-service production wiring (see
  `security-watchdog-infra.md`), and the dual public standalone GitHub repo the owner asked for (a
  DRAFT scaffold for that repo's README/LICENSE/install docs exists at
  `apps/claw-security-watchdog/standalone-repo-scaffold/`, explicitly not published — this repo
  stays private until the owner approves going public). That wiring must also resolve a real open
  question: the heartbeat endpoint needs some reachability for a free external uptime checker,
  while it shares a socket with the ADMIN-only alerting/admin-settings routes that must never be
  internet-reachable — publishing the whole port would expose both.
- **Auto-action defaults OFF, hard-coded** (`WATCHDOG_AUTO_ACTION_ENABLED`, default `false`) and
  must stay that way until an admin-approval flow exists on the dashboard. A watchdog whose false
  positive can take a real action on production is a bigger risk than the incident it exists to
  prevent.

## Related

- [`docs/security/incident-2026-11-27-open-ports-and-signup-farm.md`](../../security/incident-2026-11-27-open-ports-and-signup-farm.md)
  — the incident this service answers.
- [`docs/changes/2026-11-28-security-program-and-model-sizes.md`](../../changes/2026-11-28-security-program-and-model-sizes.md)
  — the wider security program this service is one piece of.
