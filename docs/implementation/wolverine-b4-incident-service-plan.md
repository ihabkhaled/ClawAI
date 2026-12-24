# B4 build plan: `claw-incident-service`

Status: READY TO BUILD (2026-11-28). Companion to
[self-healing-coding-agent-plan.md](self-healing-coding-agent-plan.md) (§5-§8) and
[ADR-229](../13-adr/adr-229-wolverine-planes-and-incident-intake.md); threats in
[agent-incident-threat-model.md](../03-architecture/agent-incident-threat-model.md); cases in
[wolverine-adversarial-suite-catalog.md](../16-quality-engineering/wolverine-adversarial-suite-catalog.md).
Delivery checklist: [`skills/add-a-new-service.md`](../../skills/add-a-new-service.md).

## 1. Settled inputs (owner, 2026-11-28)

| Item               | Value                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Home               | Its own service and database (not a module in agent-service).                                                 |
| Identity           | User access token plus a per-installation Ed25519 key; every batch signed.                                    |
| Limiters           | Fail closed on Redis error, timeout or malformed reply.                                                       |
| nginx              | Own zone `incident_ingest`, body cap, `limit_conn`; production only after the owner's deploy go.              |
| Retention          | Sanitized events 30 days, optional attachments 7 days, counts kept longer; purge job.                         |
| Healer budget (B7) | 10 US dollars a day hard cap.                                                                                 |
| Hard rules         | Protected change classes need the owner; the healer never merges its own PR; a report never starts execution. |

Proposed values to pin in the first pull request, each with a unit test: port **4023** (the next free port per
`context/port-and-service-map.md`; 4022 is the live service), database `claw_incident`, route `/api/v1/incidents`,
skew window 120 s, nonce TTL 600 s, request body cap 256 KB, 50 events per batch, JSON depth 6, string cap 4 000
characters, log tail cap 8 000 characters, 5 active keys per account.

## 2. Data model (Prisma, additive)

| Model             | Fields (minimum)                                                                                                                                                                                                                                         | Notes                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `InstallationKey` | id, userId, installationId, publicKey, status, createdAt, revokedAt, rotatedFromId                                                                                                                                                                       | Unique (userId, installationId, publicKey). Private keys never reach the server.   |
| `IncidentEvent`   | eventId (unique), userId, installationId, keyId, eventType, extensionVersion, osFamily, toolName, errorCode, stackFingerprint, sanitizedMessage, logTail, attempt, outcome, retryable, contentHash, trustStatus, quarantineReason, receivedAt, expiresAt | Idempotent by eventId. `expiresAt` = receivedAt + 30 days.                         |
| `Incident`        | id, fingerprint (unique with component + version), count, firstSeenAt, lastSeenAt, state, severity (server), affectedVersions                                                                                                                            | State machine: plan §8. B4 only creates RECEIVED, VALIDATED, QUARANTINED, GROUPED. |
| `IncidentCounter` | day, fingerprint, count                                                                                                                                                                                                                                  | Kept after events expire.                                                          |
| `IncidentConfig`  | key, value, updatedBy, updatedAt                                                                                                                                                                                                                         | Kill switches. Defaults OFF. Unreadable = refuse.                                  |
| `IncidentAudit`   | id, actorId, action, target, before, after, at                                                                                                                                                                                                           | Append-only.                                                                       |

## 3. Routes (v1)

| Route                                           | Auth                                      | Purpose                                                                                                             |
| ----------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `GET /incidents/challenge`                      | user token                                | Single-use registration challenge.                                                                                  |
| `POST /incidents/keys`                          | user token + signature over the challenge | Register an installation public key.                                                                                |
| `POST /incidents/keys/:id/rotate`               | signature by the old key                  | Rotate.                                                                                                             |
| `DELETE /incidents/keys/:id`                    | user token (own key)                      | Revoke.                                                                                                             |
| `POST /incidents/events`                        | user token + per-batch signature          | Accept a batch. 202 stores only; 401 one message for every refusal; 413 over cap; 429 over budget; 503 fail-closed. |
| `GET /incidents/mine`, `DELETE /incidents/mine` | user token                                | The user sees and deletes what they sent.                                                                           |
| `GET/PUT /incidents/admin/config`               | admin                                     | Kill switches, audited.                                                                                             |
| `GET /incidents/admin/*`                        | operator                                  | Incidents, quarantine.                                                                                              |
| `GET /incidents/healer/*`                       | read-only healer credential (B7)          | Sanitized pull only. Not built in B4.                                                                               |

Check order for `POST /incidents/events`: size → token → budgets → freshness → signature → nonce claim → schema →
sanitize → store → queue pointer. No route calls a model, shell, git or deploy.

## 4. Work packages (each lands with tests; order matters)

| #   | Package                                                                                                                                               | Files / places                | Done when                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------- |
| P1  | Service skeleton: health, config (Zod), Prisma, Dockerfiles, `CLAUDE.md`                                                                              | `apps/claw-incident-service/` | Builds, typechecks, health answers over HTTPS                 |
| P2  | Every wiring place from `add-a-new-service` (compose files, nginx, TLS hosts, installers, env, prod manifest, CI matrix, health service, ports, docs) | see checklist §0-§13          | `comm` gap list is empty; routing test passes                 |
| P3  | `IncidentBudgetRepository` (fail closed), nonce store, config service                                                                                 | module                        | Redis-down, slow and malformed replies refuse                 |
| P4  | Key registration, rotation, revocation                                                                                                                | module                        | Signature, replay and cross-account cases pass                |
| P5  | Ingest: schema (`.strict()`, `$`-keys refused, caps, decompression ceiling), signature, sanitizer, idempotent store                                   | module                        | The authenticity, replay, flood and injection ADV groups pass |
| P6  | Grouping, queue with DLQ and TTL, retention purge job                                                                                                 | module + RabbitMQ             | At-least-once proven; purge tested with a fake clock          |
| P7  | Own-data view and delete, admin config and quarantine                                                                                                 | controllers                   | Authz tests; audit rows                                       |
| P8  | Adversarial suite wired into CI for intake paths                                                                                                      | tools + CI                    | Any unauthorised side effect fails the build                  |
| P9  | Live proof on the local stack (local dev users only), QA record with 15 lanes, service guide, runbooks                                                | docs                          | Evidence record complete                                      |

## 5. Test plan

The B1 catalog (243 case ids, 232 templates) is the source. B4 runs the authenticity, replay, flood and cost, schema
and injection, and kill-switch groups. Every control has an ON and an OFF test. Load: a flood of duplicate events costs
one `Incident` row; a Redis outage refuses with 503 and never allows. Prompt-injection cases in B4 only prove storage and
fencing, because no model reads reports before B7.

## 6. Not in B4

The extension diagnostic SDK (B5), the model team (B6), the healer (B7-B9), the healer pull API, auto-release.

2026-12-24: a smaller first step of the healer was built after B4 (fix requests and a person-started runner, no healer VM
and no pull API): [ADR-229 update](../13-adr/adr-229-wolverine-planes-and-incident-intake.md),
[runbook](../11-runbooks/runbook-self-healing.md).

## 7. Open before P2

Whether the admin pages live in the existing admin UI (default: yes, one page),
and the legal review of retention (30 / 7 days proposed and approved by the owner).
