# Service guide: incident-service

| Item     | Value                                                                             |
| -------- | --------------------------------------------------------------------------------- |
| Package  | `apps/claw-incident-service`                                                      |
| Port     | 4024 (HTTPS)                                                                      |
| Database | PostgreSQL `claw_incident` (`pg-incident`, host port 5461), plus the shared Redis |
| Gateway  | `/api/v1/incidents`                                                               |
| Decision | [ADR-229](../13-adr/adr-229-wolverine-planes-and-incident-intake.md)              |
| Threats  | [agent-incident-threat-model](../03-architecture/agent-incident-threat-model.md)  |
| Plan     | [B4 build plan](../implementation/wolverine-b4-incident-service-plan.md)          |
| Runbook  | [runbook-incident-service](../11-runbooks/runbook-incident-service.md)            |

## What it does

It accepts signed, opt-in diagnostic reports from the coding agent, sanitizes and stores them, and groups equal failures into
one incident. Sanitizing removes secrets by shape and name (bare hex keys of 48 characters or more too), encoded text,
paths, URLs, emails, IPv4 and IPv6 addresses (loopback stays) and phone numbers written with `+`. A user can see and delete what they sent. A report is attacker-controlled text: it is evidence, never an
instruction. No route calls a model, a shell, git or a deploy.

An incident that passes the `incident.fix*` conditions can become a **fix request** (REQ-HEAL-001): the service only keeps
its state; a runner outside it (`tools/healing`) prepares and tests a patch file in a sealed container, for a person to review
([runbook](../11-runbooks/runbook-self-healing.md)).

## Routes

The contract is section 3 of the build plan; the code is the authority.

| Route                                                                  | Who                                           |
| ---------------------------------------------------------------------- | --------------------------------------------- |
| `GET /incidents/challenge`, `POST /incidents/keys`                     | A signed-in user registering a device         |
| `POST /incidents/keys/:id/rotate`, `DELETE /incidents/keys/:id`        | The key's owner                               |
| `POST /incidents/events`                                               | User token plus a signature per batch         |
| `GET /incidents/mine`, `DELETE /incidents/mine`                        | The user, own data only                       |
| `/incidents/admin/*`                                                   | Operators                                     |
| `POST /internal/incident-fixes/claim`, `/:id/heartbeat`, `/:id/result` | The fix runner (`INCIDENT_HEAL_TOKEN`)        |
| `GET /incidents/admin/fix-requests`, `POST …/:id/review`               | Admin (rejecting a claimed one stops the run) |

## Two switches, both off by default

1. **Does the container exist?** `CLAW_INCIDENT_SERVICE` in the production `.env` (compose profile `incident`). Off: no
   container, no database, nothing asked by the deploy, `/api/v1/incidents` answers 502 at the edge, and health-service lists
   the service as disabled, not down. Development always runs it.
2. **Does it accept anything?** The kill switches in the `IncidentConfig` table. Missing or unreadable means refuse. Taking
   reports needs `ingest` and `uploads` both ON (either OFF gives the same 403 `INCIDENT_DISABLED`); new devices need
   `key_registration`; claiming a fix request needs `repair_jobs` (off also stops a running one). Money: a claim reserves
   `incident.fixRunCapCents` against `incident.fixDailyCapCents` (table `fix_spend`, UTC day). The runner sees report text of
   accounts that are enrolled now, and of no other; a waiting request whose accounts were removed is not handed out. The switches and the enrolment list have no screen: they are API only (`/incidents/admin/config`). The rest are reserved for later batches.

The edge answers `/api/v1/incidents` with 502 while the container is absent. Before this service existed the path fell
through to the frontend; it now answers 502 like every other service route whose upstream is down. That is accepted.

## Limits in front of the service

Both nginx edges give `/api/v1/incidents` a 256 KB body cap, a 10 s body timeout, the `incident_ingest` zone (60 requests a
minute per address, burst 30) and at most 10 connections per address (`incident_conn`). The per-account and per-key budgets are
in the service and fail closed when Redis does not answer.

## Retention and audit

- Events live `incident.eventRetentionDays` (30), counts and groups `incident.counterRetentionDays` (400), replaced and revoked
  installation keys `incident.inactiveKeyRetentionDays` (90). A sweep inside the service deletes them, so **a stopped service
  keeps expired personal data**: switch intake off with the kill switches, and stop the service only to remove it with its
  database ([runbook](../11-runbooks/runbook-incident-service.md)).
- Account erasure comes from auth's `user.deleted` message (sent at 0, 1 h and 24 h, then never again); the consumer must be
  running to receive it.
- The audit table (`incident_audit`) is append-only: a trigger refuses every DELETE and TRUNCATE. **Decision (2026-12-23):**
  audit rows hold the actor id (cleared on erasure), an action, a fixed target and switch values, never report text, and they are
  kept for the life of the service. Pruning would need a migration that relaxes the trigger for one role; it is not written
  because the table grows only with operator actions (a handful a day) and refused admin calls.
- A refused admin call (a signed-in non-admin) writes an `ADMIN_DENIED` row from `IncidentAdminDeniedFilter`.

## Configuration

`INCIDENT_SERVICE_PORT`, `INCIDENT_DATABASE_URL`, `PG_INCIDENT_*` and the shared Redis, RabbitMQ, JWT and auth-service values.
Its one secret of its own is the optional `INCIDENT_HEAL_TOKEN` (32 characters or more; unset refuses the runner). Limits are registry settings, not variables. In production the compose file blanks `ENCRYPTION_KEY`,
`PLUGIN_ENCRYPTION_KEY`, `PAYMENT_TOKEN_ENCRYPTION_KEY` and `HIGHLIGHT_WORKER_TOKEN` for this container (threat A14); it still
reads the rest of `.env`, the shared `JWT_SECRET` included.

## Not live

The coding agent can send reports (setting `clawAI.diagnosticReports`, off by default), and nothing is taken until the
switches are on. It reports failed runs and tool calls with invalid arguments, as codes and counts only. The model team (B6) does not exist. Fix preparation is built with every switch off and has run end to end
only with a stand-in model. Go-live steps: [runbook-self-healing](../11-runbooks/runbook-self-healing.md).
