# Incident Service

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

Takes diagnostic reports from the coding agent: checks who sent them, cleans them, stores them and groups them.
Port 4024, database `claw_incident`, public routes under `/api/v1/incidents`. Plan:
[wolverine-b4-incident-service-plan](../../docs/implementation/wolverine-b4-incident-service-plan.md). Threats:
[agent-incident-threat-model](../../docs/03-architecture/agent-incident-threat-model.md). Decision:
[ADR-229](../../docs/13-adr/adr-229-wolverine-planes-and-incident-intake.md).

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Rules that must not break

- **A report is hostile text.** Store it cleaned, never act on it. No code here calls a model, a shell, git, a deploy or
  any URL from a report.
- **Everything is OFF by default.** Switches and the enrolment list live in `incident_config` (`IncidentConfigKey`). A
  missing row is OFF; a table that cannot be read refuses with 503.
- **Every limiter fails closed.** `RedisService` rejects on any error and returns script replies unread; an error, a
  timeout or a strange reply is a refusal. Never copy the fail-open counters of agent-, audit- or auth-service.
- **One answer for every 401.** Refuse only with `incidentException(code)`. `IncidentErrorFilter` gives every 401 the same
  body and logs an unexpected failure by class name only. Never log payload text, tokens, keys, nonces or signatures.
- **The batch body is raw bytes.** `main.ts` keeps `POST /api/v1/incidents/events` as a `Buffer` (JSON only, no
  compression, 256 KB) because the signature covers those bytes. Nothing may parse it before the signature is checked.
  Measure it with `byteLength`: a parsed body has none, and CodeQL reads `.length` here as type confusion.
- **The signed text is a wire contract.** `buildBatchSigningText` and its two siblings are pinned by tests and rebuilt by
  the extension. A change is a new `-v2` text, never an edit.
- **Who sent it comes from the token and the stored key row**, never from the body. A foreign id is the same 404 as a
  missing one.
- **Numbers are settings** (`modules/tunable-settings/settings/incident.settings.ts`, `incident.*`). Limit keys fail with
  refuse. The body cap, the batch cap and the 30-day retention can only be lowered.
- **Fix requests only record state.** The work runs in `tools/healing`, inside a throwaway container. A claim reserves
  the whole per-run money cap against the daily cap before anything runs.
- **`incident_audit` is append-only** by a database trigger; only `actor_id` may be cleared, for account erasure.

## Layout

| Path                        | Holds                                                                        |
| --------------------------- | ---------------------------------------------------------------------------- |
| `modules/incidents`         | The contract: DTOs, types, enums, ports, tokens, signing texts, error codes  |
| `modules/incident-guard`    | Budgets, nonces and challenges, kill switches, audit writes                  |
| `modules/incident-keys`     | Challenge, register, rotate, revoke                                          |
| `modules/incident-ingest`   | Batch route, strict parser, sanitizer, idempotent store                      |
| `modules/incident-grouping` | Queue, fingerprints, incidents and counters, purge and re-queue sweeper      |
| `modules/incident-own-data` | A user's view and delete, account erasure                                    |
| `modules/incident-admin`    | Switches, incidents, quarantine, audit; ADMIN only, every read audited       |
| `modules/incident-fixes`    | Fix requests: runner claim, stop check, result; reviewer decision; daily cap |
| `modules/tunable-settings`  | The settings registry, at `incidents/admin/tunable-settings`                 |

Modules talk through the ports in `incident-ports.types.ts` and the tokens in `incident-tokens.constants.ts`; no module
imports another module's class. `app/__tests__/route-access.inventory.spec.ts` fails when a new route is public or an admin
route has no role.

## Not here

The healer VM and its pull API, the model team, attachments, and checks of a report against the release manifest.
