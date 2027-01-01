# Service Guide — `claw-agent-service`

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-agent-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

> Port 4015. PostgreSQL DB `claw_agent`. Owns: `AgentSession`, `TerminalCommand`,
> `LocalRepo`, `FileWatchEvent`, `Device`, `RefreshToken`, `PairingRequest`,
> `DeviceCodeRequest`.

Post-Phase-A architecture (ADR-015).
Master plan: `C:\\Users\\Ihab\\.claude\\plans\\melodic-leaping-donut.md`.
Audit: `.claude/Integrations/04_desktop_agent__01_full_audit_and_power_expansion_report.md`.

## Scope

Backend surface for (a) the desktop CLI's pairing/auth/refresh flows and (b) the
webapp's device-management UI. Retains the legacy v1 terminal-command approval
queue and file-watch ingest behind a compatibility guard during Phase A → Phase B.

## Authentication modes

Three coexist:

1. **User JWT** (via `@claw/shared-auth`) — webapp-initiated calls:
   `/auth/pair/approve`, `/auth/device-code/approve`, `/devices/*`, plus
   existing `/sessions`, `/commands`, `/events`, `/repos` admin endpoints.
2. **Device access token (JWT)** — issued by `/auth/pair/poll` or
   `/auth/device-code/token`, 15-min TTL. Claims: `sub`, `deviceId`, `scopes`,
   `jti`, `orgId`. Verified by `DeviceAccessGuard`. Signed with a key derived from
   `JWT_SECRET` (context `claw:agent-device-access-token:v1`), so no other service
   accepts it (ADR-269).
3. **Legacy `sessionKey`** — `CompatAgentGuard` on heartbeat /
   `/commands/pending` / `/commands/:id/complete` / `/events`. Responses carry
   `Deprecation: true` and `Sunset: 2026-07-01`.

Guard order on shared endpoints: `DeviceAccessGuard` → `AgentKeyGuard` fallback,
wrapped by `CompatAgentGuard`.

## Endpoints

| Verb  | Path                                           | Auth                                             |
| ----- | ---------------------------------------------- | ------------------------------------------------ |
| POST  | /api/v1/agent/auth/pair/init                   | public                                           |
| POST  | /api/v1/agent/auth/pair/approve                | User JWT                                         |
| POST  | /api/v1/agent/auth/pair/deny                   | User JWT                                         |
| POST  | /api/v1/agent/auth/pair/poll                   | public                                           |
| POST  | /api/v1/agent/auth/device-code/create          | public                                           |
| POST  | /api/v1/agent/auth/device-code/token           | public                                           |
| POST  | /api/v1/agent/auth/device-code/approve         | User JWT                                         |
| POST  | /api/v1/agent/auth/device-code/deny            | User JWT                                         |
| POST  | /api/v1/agent/auth/refresh                     | public                                           |
| GET   | /api/v1/agent/devices                          | User JWT                                         |
| GET   | /api/v1/agent/devices/:id                      | User JWT                                         |
| PATCH | /api/v1/agent/devices/:id                      | User JWT                                         |
| POST  | /api/v1/agent/devices/:id/revoke               | User JWT                                         |
| POST  | /api/v1/agent/sessions                         | User JWT                                         |
| GET   | /api/v1/agent/sessions                         | User JWT                                         |
| POST  | /api/v1/agent/sessions/:id/heartbeat           | CompatAgentGuard                                 |
| GET   | /api/v1/agent/commands/pending                 | CompatAgentGuard                                 |
| POST  | /api/v1/agent/commands/:id/complete            | CompatAgentGuard                                 |
| POST  | /api/v1/agent/events                           | CompatAgentGuard                                 |
| GET   | /api/v1/agent/organizations/policy/effective   | User JWT                                         |
| GET   | /api/v1/agent/organizations/:id/policy         | User JWT                                         |
| PUT   | /api/v1/agent/organizations/:id/policy         | User JWT (OWNER/ADMIN)                           |
| POST  | /api/v1/agent/organizations                    | User JWT (caller becomes OWNER)                  |
| GET   | /api/v1/agent/organizations                    | User JWT (own memberships)                       |
| GET   | /api/v1/agent/organizations/:id/members        | User JWT (member)                                |
| POST  | /api/v1/agent/organizations/:id/members        | User JWT (OWNER/ADMIN; OWNER role only by OWNER) |
| GET   | /api/v1/agent/organizations/:id/devices        | User JWT (OWNER/ADMIN)                           |
| POST  | /api/v1/agent/organizations/:slug/sso/metadata | User JWT (OWNER/ADMIN)                           |
| POST  | /api/v1/agent/organizations/:slug/sso/callback | public (IdP-signed)                              |

### Organization policy

`policy/effective` is what a coding-agent client asks for. It is deliberately
not under `:id`: a client does not know which organizations its user belongs to
and should not have to ask. The response is the **intersection** of every
organization the caller is a member of, so belonging to a permissive
organization cannot loosen a stricter one, and it never names the organization
that imposed a constraint — a member of two must not learn one's policy from the
other's.

Every field narrows and none widens. That is what makes it safe to deliver over
an authenticated HTTPS request rather than as a signed document: a forged policy
could only refuse work, never grant it. Entitlements, which gate money, already
arrive the same way. A signed distribution would additionally survive a
compromised backend and is left for the day that threat is in scope.

Two asymmetries are deliberate. Reading an organization's own policy needs only
membership, because a member is entitled to know the rules they are held to;
writing needs OWNER or ADMIN. And a non-member reading gets `404`, not `403`,
because telling them the organization exists is itself a disclosure.

The intersection rules live in
`src/modules/fleet/utilities/policy-intersection.utility.ts`. The one that
surprises people: an **empty allowlist means "everything"**, so combining `[]`
with `['a']` yields `['a']`, not `[]`.

### Screen control switch (`desktopUse`, 2026-12-24)

One field grants instead of narrowing, so it is off unless a platform admin turns it on.

- **Why:** the coding agent's screen control (its ADR 0010) stays refused unless `policy/effective` says
  `desktopUse: "allow"`. Before, nothing on the server could say it, so it was refused for everyone.
- **What:** the registry setting `agent.desktopControlAllowed` (`src/modules/tunable-settings/settings/agent.settings.ts`,
  boolean, default **off**, danger `dangerous`). Admin API `GET|PUT|DELETE /api/v1/agent/admin/tunable-settings`
  (ADMIN, `ADMIN_SYSTEM_VIEW` to read, `ADMIN_SETTINGS_MANAGE` to write, audited as `settings.changed`).
- **Who gets the field:** only a client that asks with `?capabilities=desktop-screen`, and only while the setting is on.
  Clients released before the field parse the policy strictly and would drop the whole organization policy over an
  unknown key.
- **Narrowing:** an organization whose `allowedTools` list is not empty and lacks `desktop.screen` stays closed.
- **Failure:** a setting that cannot be read is off; the rest of the policy is still served.
- **Delay:** a replica sees a change within about a minute; a running editor at its next policy fetch.
- **Turn it on only** after a released extension version passed the 55 misuse cases (the extension's release gate).
- Tables `tunable_settings`, `tunable_setting_history` (migration `20261224120000_add_tunable_settings`); metrics
  `claw_agent_settings_*` at the internal `GET /api/v1/metrics`, Prometheus job `claw-agent-settings`.

### Organization access (REQ-SEC-001 / SEC-005)

Every organization check goes through `OrganizationAccessService`
(`src/modules/fleet/services/organization-access.service.ts`), called from the
service layer with the caller's own id — never a guard that trusts `:id`.

- **Reads** (members, own policy) need membership. **Mutations** (add member,
  policy, SSO metadata) and the device matrix need OWNER or ADMIN of THAT
  organization.
- A stranger, a missing id and an unknown slug all get the same `404
Organization not found`. A member without the role gets `403`.
- **Only an OWNER may grant OWNER.** An ADMIN cannot mint a rank above their own.
- **Adding an existing member is `409`**, never a role change. That is what
  closes "re-add myself as OWNER".
- **Platform roles do not reach in.** A platform `ADMIN` who is not a member is
  an outsider. No permission in the catalog grants cross-organization access.
- There is no remove-member, change-role or delete-organization endpoint yet.
  Whoever adds one must refuse removing or demoting the **last OWNER**.

- `Device(id, userId, orgId?, name, hostname, os, platform, agentVersion,
scopesCsv, status[ACTIVE|REVOKED], lastSeenAt, lastIp, revokedAt, revokeReason,
metadata, createdAt, updatedAt)`
- `RefreshToken(id, deviceId, tokenHash, jti, status[ACTIVE|USED|REVOKED],
expiresAt, usedAt, replacedById, createdAt, lastUsedIp)`
- `PairingRequest(id, codeHash, stateNonce, deviceHint, loopbackPort,
status[PENDING|APPROVED|DENIED|EXPIRED|CONSUMED], ...)`
- `DeviceCodeRequest(id, userCode, deviceCodeHash, deviceHint, intervalSeconds,
slowDownUntil, offenceCount, status, ...)`
- `AgentSession` gained optional FK `deviceId?` and `deprecatedKey` boolean.
- `OrganizationPolicy(id, organizationId unique, allowedTools[], allowedModels[],
maximumRisk, deniedEffects[], requireApproval[], maximumRetentionDays,
minimumPermissionMode?, createdAt, updatedAt)` — one row per organization,
  created on first write. Every default is the widest possible value, so the
  migration changes nothing until an administrator narrows a field; a migration
  that tightened on arrival would lock out every member of every organization the
  moment it ran.

## Events (`claw.events`, topic)

- v1 retained: `agent.session_connected`, `agent.session_disconnected`,
  `agent.command_requested|approved|rejected|completed`.
- **New:** `agent.device_paired`, `agent.device_revoked`, `agent.token_rotated`,
  `agent.token_reuse_detected`.

Consumer: audit-service.

## Auth route rate limiter

`@AgentAuthRateLimit(policy)` (pair init/poll, device-code create, refresh, SSO callback; rules/58) counts in Redis
before validation under `agent:auth:rl:*`. It **fails closed** (ADR-230): a Redis error, no answer within 250 ms or a
malformed reply gives 503 `AUTH_RATE_LIMITER_UNAVAILABLE` with `Retry-After: 30`. `RedisService.incrWithTtlStrict`
throws on a malformed reply; `incrWithTtl` is unchanged. nginx adds a per-address `agent_api` zone on `/api/v1/agent`.

## Redis keys

- `agent:revocation:device:<id>` — access-token short-circuit.
- `agent:revocation:jti:<jti>` — token-level revocation.

TTL matches `AGENT_ACCESS_TTL_SECONDS`.

## Environment

New: `AGENT_ACCESS_TTL_SECONDS` (900), `AGENT_REFRESH_TTL_DAYS` (30),
`AGENT_PAIRING_TTL_SECONDS` (120), `AGENT_DEVICE_CODE_TTL_SECONDS` (900),
`AGENT_REFRESH_GRACE_SECONDS` (15).
Retained: `AGENT_DATABASE_URL`, `AGENT_PORT`, `REDIS_URL`, `RABBITMQ_URL`,
`JWT_SECRET`, `ENCRYPTION_KEY`, `NEXT_PUBLIC_APP_URL`.
Account standing (ADR-269): `AUTH_SERVICE_URL` (default `https://auth-service:4001`)
and `INTER_SERVICE_AUTH_TOKEN`.

## Managers (scheduler)

- `AgentSessionManager` — stale-session sweeper (60 s).
- `AgentCommandManager` — existing.
- `PairingCleanupManager` — new; 30 s sweep of pending pairing/device-code.
- `RefreshCleanupManager` — new; hourly purge of old refresh rows.
- `AccountStandingSweeperManager` — 60 s; see "Blocked accounts" below.

## Testing

- `npm run test --workspace apps/claw-agent-service` (unit).
- `bash qa/test-agent-phase-a.sh` (integration + DB + logs).
- Manual UI: `/agent/connect?pairingCode=…`, `/agent/pair?code=<user code>` (the device-code verification page, added
  2026-12-03; the link was dead before), `/settings/devices`,
  `/settings/devices/:id`.

## Observability

Pino log redaction covers: `authorization`, `password`, `refreshToken`,
`accessToken`, `pairingCode`, `userCode`, `deviceCode`, and the same fields in
response bodies. Every pair/approve, rotation, reuse-detect, and revoke emits
a RabbitMQ event consumed by audit-service.

## Cron for prompt routines (F099, 2026-10-01)

`POST agent/scheduled-commands` with `kind: "PROMPT"` takes `cron` (five fields,
read in **UTC**, at most every 5 minutes, same grammar as the client) instead of
`intervalMinutes`; exactly one of the two. The normalised expression is stored in
`scheduled_commands.cron` (migration `20261001100000_add_prompt_routine_cron`, NULL
for every existing row) and decides `nextRunAt` at creation and after each fire;
`intervalMinutes` holds the 5-minute floor as an unused placeholder. A stored
expression that no longer yields a date falls back to the interval. The signed
webhook trigger is below ("Routine webhook"). Time zones are open
(per-routine secrets are built, see "Routine secrets" below): see `docs/14-risk-debt/coding-agent-backend-decisions-2026-10.md`.

## Remote triggers, channels and runners (2026-09-29)

- **Remote trigger:** `POST /agent/scheduled-commands/:id/trigger` fires an owned
  scheduled command now. `idempotencyKey` is kept in Redis for 24h, so a retry
  returns the same command instead of running twice. 404 when not owned, 409
  when the device is offline or the same key is still running.
- **Channels** (`src/modules/channels/`): an HMAC-verified public webhook (raw
  body + 5-minute timestamp window, 16 KB cap) drops alerts into a per-user
  Redis inbox (newest 100, 7-day TTL); the owner reads and acknowledges it. The
  per-user secret is derived from the encryption key, not stored, so rotating
  one user's secret means rotating the master key.
- **Runners** (`agent-runner.controller.ts`): register, list, dispatch to a
  runner or by label, claim one job at a time; every user endpoint is scoped to
  the caller's own runners and jobs still pass the command policy check.
- **Runner identity (F100, 2026-09-30):** registration returns a `runnerToken`
  (`clwr_` + 256 random bits) shown once; only its SHA-256 lives in
  `runner_credentials`. The session key is minted but never returned for a
  runner. `POST agent/runners/heartbeat`, `/claim` and
  `/jobs/:commandId/complete` accept ONLY that token (`RunnerTokenGuard`); a
  user JWT, device token or session key is 401. Owners rotate
  (`POST :id/credential/rotate`, old token dies immediately) and revoke
  (`DELETE :id`, token revoked + session DISCONNECTED); another user's runner
  is 404. Heartbeat expiry: a runner whose last heartbeat is older than
  `RUNNER_HEARTBEAT_TTL_SECONDS` (120 s) is not listed, gets no job and
  claims nothing; its next heartbeat revives it. Completing a job not
  addressed to the calling runner is 403.
- **Runner report at heartbeat (F100 step 1, 2026-10-01):**
  `POST agent/runners/heartbeat` takes an optional body `{ agentVersion?,
platform? }` (`runnerHeartbeatSchema`; a missing body is an empty report, so
  existing runners are unchanged; unknown keys are dropped). It is written to
  the session's existing `agentVersion` and `platform` columns in the same
  update as the heartbeat, so a refused (revoked) heartbeat records nothing, and
  `GET agent/runners` shows the current values. It is self-reported and
  unsigned: it informs the owner and decides nothing. There is no organization
  runner-version policy and no enforcement yet; both need a signing-key decision
  first (`docs/14-risk-debt/coding-agent-backend-decisions-2026-10.md`). No migration.
- **Runner version policy (F100 step 2, 2026-10-01, ADR-142):** staged, fail-open,
  unsigned. `organization_policies` gains `minRunnerVersion` (semver), `allowedRunnerPlatforms`
  (normalized names; `[]` refused, `null` = no opinion), `runnerPolicyMode` (`off` default |
  `report` | `enforce`) and `requireVersionReport`; edited through
  `PUT agent/organizations/:id/policy` (owner/admin), read by members at
  `GET agent/organizations/:id/runner-policy`, never part of `policy/effective` (the extension
  parses that strictly). `RunnerPolicyService.evaluate(ownerId, report)` judges each
  organization on its own terms (worst verdict wins) and returns `compliant` /
  `noncompliant` / `unknown` / none. `off`: nothing happens. `report`: flag on the session
  (`runnerCompliance`, `runnerComplianceReason`, shown as `compliance` on `GET agent/runners`),
  an audit log line `runner.policy.verdict` once per change, never rejected. `enforce`: heartbeat
  and registration answer 403 `RUNNER_POLICY_VIOLATION` only for a definite violation of a set
  constraint; a runner that reports nothing is `unknown` and passes unless
  `requireVersionReport`. A refused heartbeat records the reason but does not revive the runner.
  Any policy read error lets the runner through. Self-reported: it finds stale runners, it proves
  nothing; real attestation waits for the signing-key decision. Migration
  `20261001120000_add_runner_policy` (idempotent). Live recipe: PUT the policy with
  `runnerPolicyMode: "report"` and a `minRunnerVersion` above a test runner's version, send a
  heartbeat with `{agentVersion}`, read `compliance` on `GET agent/runners`; switch to `enforce`
  and the next heartbeat answers 403; set `off` to roll back.
- **Prompt routines (F099, 2026-09-30):** `POST agent/scheduled-commands` with
  `kind: PROMPT` (`prompt`, optional `model` as `PROVIDER/model`, optional
  `repoRef` = workspace folder name, `runnerLabels`) needs no device
  (`deviceId` is nullable). When due, `SchedulerManager` hands it to
  `RunnerService.dispatchPrompt`, which queues an APPROVED `TerminalCommand`
  with `kind: PROMPT` on the owner's live runner carrying every label; none
  live = deferred to the next tick. The portal does not approve prompts: the
  runner runs it through the headless SDK and approves each tool call under
  the `approvalPolicy` it registered with (`ASK`, or
  `AUTO_APPROVE_READ_ONLY` = reads only; writes/commands always ask).
  Omitting `kind` keeps the old COMMAND behaviour. Migration
  `20260930130000_add_prompt_routines_and_runner_credentials`.
- **Resume manifest (F095, 2026-10-01):** `GET agent/runners/:id/resume` (user JWT, owner
  only; another user's runner and a missing one are the same 404) returns
  `{ runner: RunnerView, online, protocol }`: the runner's name, labels, platform, version
  and approval class (`ASK` or `AUTO_APPROVE_READ_ONLY`), whether it is connected with a
  fresh heartbeat, and the backend's runtime protocol descriptor (only these keys: `versions`, `preferred`, `transports`,
  `features`, `limits`). A revoked, expired or
  stale runner still answers, with `online: false`, so a client can say the runner is gone
  instead of erroring. It carries no credential. The runner's TOOL list is not in it: the
  server never sees it, and a client reconciles tools from the runtime-v2 manifest it sends
  with each run. The thread side is chat-service `repositoryRef` on `createThread`. No migration.
- **Runtime protocol answer (2026-12-24):** `GET agent/runtime/protocol` sends only the original keys. A client that
  understands the optional run-start fields asks with `?include=start-fields` and also gets `startFields`
  (`workspaceContext`, `research`, `routingMode`, `clientIntent`, `readOnly`, `emptyReadOnlyCatalog`,
  `longPrompt`, `chatTurn`, `approvalCards`, `outsideReading`, all `true`).
  `emptyReadOnlyCatalog` says a read-only run may send `toolDefinitions: []`; it also marks the first release that
  really runs web research for a read-only run ([cases](service-guide-chat-runtime-v2-cases.md)). Before this fix the key was
  sent to everybody since v1.333: every extension up to 1.151 parses the answer strictly, rejected all of it, and used
  the old chat engine with a false "update your server" notice. Never add a key to the default answer.
- **Routine webhook (F099 repository-event trigger, step 1, 2026-10-01):** a signed
  webhook fires one PROMPT routine now, for a CI step, a GitHub Action or a relay.
  Owner endpoints (user JWT, 404 for a routine that is not theirs, 400 on a shell
  COMMAND routine): `GET|PUT agent/scheduled-commands/:id/webhook` (`{ enabled }`)
  and `POST .../webhook/rotate`; they return the URL, the secret and the signing
  format. Receiver: `POST agent/routines/webhook/:routineId` (`@Public()`, 202),
  signed like the channels webhook (`x-claw-signature: sha256=HMAC(secret,
"<timestamp>.<raw body>")`, `x-claw-timestamp`, 5-minute window, 16 KB cap).
  Trust model: OFF by default (`scheduled_commands.webhookEnabled`, migration
  `20261001110000_add_routine_webhook_trigger`); the secret is per routine and
  derived from the encryption key plus `webhookSecretVersion`, never stored, and
  rotate bumps the version so the old secret dies at once; the body is NEVER
  read into the prompt (it only takes part in the signature); an unknown,
  disabled, paused or COMMAND routine answers the same 401 as a bad signature;
  the delivery window (one accepted delivery per routine per 60 s, Redis `SET NX`)
  is claimed only AFTER the signature verifies, so a stranger cannot hold it
  shut, and is released if the fire fails; the fire goes through
  `RemoteTriggerService` keyed by a digest of the signature, so a replayed
  request returns the first run (`replayed: true`) instead of a second. The
  signing format is ours: GitHub and GitLab native deliveries sign differently
  (GitHub has no timestamp), so call it from an Action or relay. A webhook fire
  also advances the routine's own schedule, like a manual trigger. Per-routine
  secrets the routine can READ (the isolation boundary) are step 2 and are not
  built here (see "Routine secrets" below). Error codes (no locale text; the extension shows the code):
  `routine_webhook_signature_missing|timestamp_stale|signature_invalid|rate_limited|payload_too_large|unsupported_kind`.
- **Routine secrets (F099 step 2, 2026-10-01, [ADR-142](../13-adr/adr-143-per-routine-secrets-isolated-and-write-only.md),
  [threat model](../03-architecture/routine-secrets-threat-model.md)):** secrets a PROMPT routine can read. Table
  `routine_secrets` (migration `20261001130000_add_routine_secrets`, idempotent; also adds
  `scheduled_commands.webhookSecretsEnabled` and `terminal_commands.routineId|routineRunSource`). Only ciphertext
  is stored: AES-256-GCM with `ENCRYPTION_KEY`, a random nonce per row, AAD over routineId + userId + name
  (`common/utilities/aes-gcm.utility.ts`). Owner routes, user JWT, a foreign routine is the same 404 as a missing
  one: `GET agent/scheduled-commands/:id/secrets` (names and dates only), `POST .../secrets` `{name, value}`
  (201, 409 duplicate, 422 over 20), `PUT .../secrets/:name` `{value}` (replace), `DELETE .../secrets/:name`,
  `PUT .../secrets-policy` `{webhookRunsReceiveSecrets}`. Name `[A-Z][A-Z0-9_]{0,63}` (no `PATH`, `NODE_OPTIONS`,
  `CLAW_*`, `LD_*` and similar), value 1 to 8192 bytes, never returned, never logged. Delivery: `claim` returns
  `secrets: [{name, value}]` on each job when the routine grants it (SCHEDULE and MANUAL runs always; a WEBHOOK
  run only if the owner turned the policy on, default off); nothing is stored on the job row. Output scrubbed
  of the routine's values before stdout/stderr are saved. Error codes: `routine_secret_not_found|exists|limit_reached|unsupported_kind`.
  The runner (extension repo) still has to export `secrets` to the SDK process: see ADR-142.
- **Device-to-session bridge fixed (IDOR):** `CompatAgentGuard` used to bind any
  `sessionId` from the request to the device's user. It now loads the session
  and answers 403 unless the device's user owns it; a missing session gets the
  same 403, so ids cannot be probed.

## References

- `docs/13-adr/adr-015-desktop-agent-auth-model.md` (design)
- `.claude/Integrations/04_desktop_agent__A_auth_replatform__0[1-4]*.md`
- `qa/test-agent-phase-a.sh`

## Recipe runner: a step is claimed before it is proposed (2026-12-25)

Two terminal events for one run can be handled at the same time (parallel steps, or two replicas), and both passes then
read the next step as `PENDING`. An auto-approved proposal runs on the person's device, so before proposing,
`RecipeRunnerManager` takes the step with `RecipeRunRepository.claimPendingStep`: one conditional `UPDATE` from
`PENDING` to `RUNNING` with a null `invocationId`. Only the pass that changed the row proposes. No migration.

- A proposal that fails or is denied goes through the step's `on_error` as before (retry returns it to `PENDING`), and
  the same pass looks at the run again, because no terminal event will come for that step.
- A process that stops between the claim and the proposal leaves `RUNNING` with no invocation. The run's wall-clock
  timeout then marks that step `FAILED`. It is not proposed again.
- A new path that proposes a step claims it first.

## Organization guardrails, prompt routines, runner tokens (2026-09-30)

- **Policy guardrails:** `OrganizationPolicy` stores `rules`, `trust` and
  `mcpServers` as JSON (migration `20260930120000_add_organization_policy_guardrails`).
  OWNER/ADMIN write through `PUT :id/policy`; members read, and non-members get 404.
  Effective policy merges across organizations: rules concatenated, trust
  grouped per org, MCP denies unioned, and allows intersected. A malformed
  block denies all.
- **F081 plugin marketplaces (2026-10-01):** `OrganizationPolicy.allowedPluginMarketplaces`
  (nullable JSON, migration `20261001090000_add_org_policy_plugin_marketplaces`) is
  served in `policy/effective`. NULL means no opinion and the field is omitted;
  `[]` means none is allowed (the client's reading); an unreadable value reads as
  `[]`. Across organizations only sources every listing organization names
  survive. `PUT :id/policy` takes it as `allowedPluginMarketplaces` (null or
  absent clears it).
- **Marketplace allowlist validation ([ADR-235](../13-adr/adr-235-organization-plugin-marketplace-allowlist.md),
  2026-11-28):** each entry must be a source the extension can resolve: `https://…`,
  `git+https://host/repo.git#ref` (no credentials, no query) or an absolute folder
  (`/opt/x`, `C:\x`). Refused with a 400 whose `errors["allowedPluginMarketplaces.<i>"]`
  holds a `PLUGIN_MARKETPLACE_*` code: `http`, `file`, `javascript`, relative or UNC paths,
  a filesystem root, `..`, credentials, whitespace or a backslash in a URL, a host that is
  not a name, control and invisible characters. At most 20 entries of 512 characters,
  counted before de-duplication (fits the 100 kB JSON limit at six bytes per character).
  Stored trimmed, without trailing `/` or `\` (the extension's comparison form) and unique;
  the cross-organization intersection compares in that form. Only OWNER/ADMIN may write;
  a member reads, a non-member gets 404. Code: `dto/plugin-marketplace-allowlist.dto.ts`,
  `utilities/plugin-marketplace-source.utility.ts`; the extension's format is copied into
  `__fixtures__/extension-organization-policy.contract.ts`. A re-save of a policy that holds
  an entry the rules now refuse (an old `http://` one) needs that entry fixed first.
- **Prompt routines:** a scheduled command can be `PROMPT` (prompt, optional
  `PROVIDER/model`, repo, runner labels). It is dispatched to the owner's
  online runner with matching labels, and waits a tick if none is online.
- **Runner tokens:** registration issues a `clwr_` token, shown once, stored as
  SHA-256, rotatable and revocable. Heartbeat, claim and complete require it. A
  runner only reports its own jobs, and gets no jobs 120 s after its last
  heartbeat (migration `20260930130000_add_prompt_routines_and_runner_credentials`).
- **Internal usage scope:** `GET /api/v1/internal/agent/organizations/:id/usage-scope`
  (service token) returns member ids to auth-service after an owner/admin
  check. `INTER_SERVICE_AUTH_TOKEN` unset refuses every call.
- **Process KILL policy:** `deny-process-kill-other-uid` denies a kill only when
  the target's `uidMatchesCurrentUser` is explicitly `false`, or is missing with
  no ownership evidence. A target with `managedByAgent: true` or a `jobId`
  (shell-launched jobs) is owned by the caller and is not denied by that rule.
  Matcher: `common/utilities/policy-target-matcher.utility.ts`.

## Mobile device token class (F097, 2026-10-01)

A phone gets a narrower device credential: `devices.tokenClass = 'mobile'`, scopes `runs:read`, `runs:approve`,
`runs:cancel` only ([ADR-144](../13-adr/adr-144-mobile-device-token-class.md), runbook
`skills/pair-and-use-a-mobile-device-token.md`). No native client exists yet.

- **Issue.** `pair/init` (public) then the owner's `pair/approve` with `tokenClass: "mobile"` (default `device`),
  then `pair/poll`. A scope list that does not fit the class is 400; the 6th live mobile device is 409.
- **Lifetimes.** Access 600 s, refresh 7 d (rotates), re-pair after 30 d. `@claw/shared-constants`
  `device-token.constants.ts`; ceilings over the desktop config.
- **Token.** Signed with a key derived from `JWT_SECRET` (HMAC, context `claw:agent-mobile-access-token:v1`),
  audience `claw-agent-mobile`, claim `cls: "mobile"`. Twelve services check only the signature of a
  `JWT_SECRET` bearer, so a plainly-signed token would be accepted by them; this one is not.
- **Routes** (`AgentMobileController`, `agent/mobile`, every call as `device.userId`, foreign id = 404):

  | Route                                                                                    | Scope          |
  | ---------------------------------------------------------------------------------------- | -------------- |
  | `GET commands`, `GET commands/:id`, `GET capabilities`, `GET capabilities/:id`           | `runs:read`    |
  | `POST commands/:id/approve`, `.../reject`, `POST capabilities/:id/approve`, `.../reject` | `runs:approve` |
  | `POST commands/:id/cancel`, `POST capabilities/:id/cancel`                               | `runs:cancel`  |

- **Default deny.** `@MobileRoute()` is the only way a route becomes phone-reachable (and then a desktop device
  token is refused there). `DeviceAccessGuard` 403s a mobile token everywhere else and a mobile route with no
  `@RequireScopes`. User routes reject it (different key and audience). Proof:
  `src/app/__tests__/mobile-token-route-inventory.spec.ts`.
- **Revoke / narrow.** `POST agent/devices/:id/revoke` (owner, user JWT) kills one phone; `PATCH agent/devices/:id`
  can narrow its scopes (applied on the next call) but refuses widening past the mobile list.
- **Audit.** `agent.mobile_action` per approve/reject/cancel (success or refused); `agent.device_paired` and
  `agent.device_revoked` carry `tokenClass`. Consumed by claw-audit-service (`AGENT_MOBILE_ACTION`).
- **Migration.** `20261001120000_add_device_token_class` (idempotent). No new env vars.

## Blocked accounts (ADR-269, 2026-12-03)

A banned, suspended, deactivated or deleted account loses every credential here
([ADR-269](../13-adr/adr-269-agent-credentials-stay-in-agent-service-and-end-with-the-account.md)).

- **Who decides.** auth-service: `POST /api/v1/internal/users/blocked` (service token, 1 to 200 ids).
- **When.** Before `POST agent/auth/refresh` issues anything (`AccountStandingService.assertAllowed`), and a 60 s
  sweep over every account that holds an active device, a not-disconnected session or an unrevoked runner credential.
- **What.** One transaction: devices and refresh tokens `REVOKED`, sessions `DISCONNECTED`, runner credentials
  revoked; `agent.device_revoked` (reason `account_blocked`) per device. Permanent: pair or register again.
- **auth-service unreachable.** Refresh answers 503 `refresh_unavailable` and the refresh token is not spent; the
  sweep revokes nothing.

## Linear text scans (2026-11-29)

**Slow regex work.** A regex that is retried from every start position of a run costs the square of the text (the cube for
the SAML attribute pattern). The agent service reads three kinds of hostile text: a signed-in user's capability proposal
(up to the 100 kB JSON body), a posted SAML response (the callback is `@Public()`, rate limited to 30 a minute per address),
and a marketplace listing's steps. Each pattern that could be driven past a second is a forward scan with the same answers;
every one has a spec that runs the old pattern and the new code on small generated texts and times 200,000 hostile
characters (budget 500 ms).

| Where                                                                       | Old pattern                                                 | Now                                                 | Old at 200,000                   | New at 200,000 |
| --------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------- | -------------------------------- | -------------- |
| Policy pattern check (`policy-regex.utility.ts`)                            | `/(\(.*\+\).*\+\|\(.*\*\).*\*\|\(.*\+\).*\{)/`              | `hasSuspiciousNestedQuantifier`                     | 41 to 55 s                       | 14 ms          |
| JWT secret in a proposal (`capability-risk.service.ts`)                     | `/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/`       | `containsJwtShape`                                  | 8.8 to 10.6 s                    | 2 ms           |
| App URL and extension marketplace trims                                     | `/\/+$/`, `/[\\/]+$/u`                                      | `trimTrailingCharacters`                            | 13 to 16 s                       | under 1 ms     |
| SAML: `Attribute` with a `Name` (callback)                                  | `<Attribute[^>]*Name="([^"]+)"[^>]*>([\s\S]*?)</Attribute>` | `findAttributeBlocks`                               | 3.7 s at 20,000; 105 s at 60,000 | 2 ms           |
| SAML: `Issuer`, `NameID`, `X509Certificate`, `SignedInfo`, `SignatureValue` | one `<Name[^>]*>…</Name>` pattern each                      | `findElementText`, `findElement`                    | 0.7 s at 75,000; 3.9 s           | 4 to 8 ms      |
| Sandbox: `$(…)`, `curl … \| sh`, `wget … \| sh`                             | three patterns in `BANNED_TERMINAL_PATTERNS`                | `containsCommandSubstitution`, `containsPipedShell` | 3.7 to 9.3 s                     | under 1 ms     |

The card-number pattern (`/\b(?:\d[ -]*?){13,16}\b/`) stays: a start reads at most 16 digits and the separators between
them, so it is linear (under 5 ms on 200,000 characters of eleven hostile shapes). The SAML spec compares the scan with the
old patterns through one digest of their answers on 895,923 generated texts (`saml-samples.helper.ts`), and a signed
mock-IdP response still verifies end to end. Live (dev stack, 2026-11-29): hostile SAML responses answer 401 in 12 to 17 ms,
a genuine one 200 in 14 ms, a 99 kB proposal of repeated JWT headers 201 in 22 ms.

The review pass measured the `Attribute` scan at sizes the first run had not used and found it still quadratic when a text
holds thousands of `Name="` markers and one far `>` (each marker searched to that `>`): 1,000,000 characters took 1.3 s and
3,200,000 took 13 s. The scan now asks the one-pass index (`lastTagEndBeforeClosing`) whether a `>` lies before the last
closing tag instead of searching for it, so the same texts take 5 ms and 20 ms. Answers did not change: an independent
comparison against the old patterns on 6,080,840 generated texts found no difference, and the spec now times four such
shapes at 1,000,000 characters.

Patterns that a person writes, and the SAML signature check, were not part of that work; see the sections below.

## Written patterns: input and time limits (2026-11-29)

A recipe `~=` (any signed-in user; the pattern may also be a parameter or an earlier step's output), the access-policy
regexes (the `pattern` column on terminal commands, every `*Regex` key of `targetMatcherJson`) and the policy globs run
on the JavaScript engine. A pattern that is not run to an answer is **refused**: nothing is truncated, and it is never
read as "no match", so it cannot walk past a DENY rule or reach an AUTO_APPROVE.

| Limit                                        | Value                                   | Constant (`policy-regex.constants.ts`) |
| -------------------------------------------- | --------------------------------------- | -------------------------------------- |
| Text a regex or `~=` runs on                 | 4,096 characters (globs have no length) | `MAX_POLICY_INPUT_LENGTH`              |
| One bounded run (a regex, `~=` or glob list) | 100 ms                                  | `PATTERN_RUN_TIMEOUT_MS`               |
| Time inside patterns for one request         | 250 ms                                  | `PATTERN_REQUEST_BUDGET_MS`            |
| Bounded runs for one request                 | 2,000                                   | `PATTERN_REQUEST_MAX_RUNS`             |

| Where                   | What the caller gets                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Capability or command   | HTTP 413 `POLICY_INPUT_TOO_LONG` (`agent.policy.input_too_long`) or 422 `POLICY_CHECK_TIMED_OUT` (`agent.policy.check_timed_out`); nothing stored or published                                   |
| Recipe `when` with `~=` | The step is **FAILED** (not SKIPPED: a skipped step satisfies the steps after it) with `RECIPE_PATTERN_INPUT_TOO_LONG`, `RECIPE_PATTERN_TIMED_OUT` or `RECIPE_PATTERN_REFUSED` in `errorMessage` |
| Recipe step proposal    | The step fails with `POLICY_INPUT_TOO_LONG` or `POLICY_CHECK_TIMED_OUT`                                                                                                                          |

`on_error` applies to a refused step, except that **a refusal is never retried**: the same values would be refused again
and every retry starts with a fresh budget, so a step that asks for a retry fails the run. `~=` also applies the policy
pattern check (256 characters, no nested quantifiers); before, it ran any pattern. A pattern that does not parse still
reads as `when = false`. The length limit applies only where a regex would run; 4,096 is the command limit of the
command routes, so no valid terminal command is refused by it. The only active regex matchers on the dev database are the
two seeded `binaryNameRegex` rules (PROCESS). File writes use globs.

**One budget per request.** A command assessment shares it with its dual-write comparison. One pass of the recipe runner
(`advance`) shares it between every ready step's `when` and the policy check of every proposal, so 100 slow steps cost
the same 250 ms as three.

**How the time limit works** (`pattern-budget.utility.ts`). `node:vm` `runInContext(..., { timeout })` is only the
watchdog: its script is the constant `task()`, and no pattern or text is compiled as code. V8 stops a backtracking
regex in the middle: on Node 24 (Windows) and Node 26 (the container), before and after native compilation, every slow
shape below was stopped at 100 to 111 ms against 100 ms, and 100 interrupts in a row all fired. No dependency was added.
The budget is charged for time **inside** the pattern only. The watchdog's start-up (about 0.1 ms idle) waits for a free
processor: with all 28 cores busy a trivial bounded run took 17 ms median, and charging that refused an ordinary
command. The run count bounds it instead.

**Measured through the services** (Windows host, 2026-11-29):

| Case                                                   | Result                                    |
| ------------------------------------------------------ | ----------------------------------------- |
| One slow rule, or one slow `~=`                        | refused after 107 to 116 ms               |
| 200 slow rules (the first refusal ends the request)    | refused after 107 to 111 ms               |
| 400 rules that each pass (quadratic, 4,000 characters) | refused after 262 to 266 ms               |
| 3,000 trivial rules (the run cap)                      | refused after 320 to 369 ms               |
| Seeded rules, idle: command / 4,096 characters / file  | median 2.9 / 8.4 / 0.9 ms, no refusal     |
| Seeded rules, all cores busy: 100 assessments          | no refusal; median 155 / 157 / 52 ms      |
| 100 file-delete assessments on one budget, idle / busy | no refusal; 400 runs, 12 to 23 ms charged |

**So one request holds the event loop for at most about 0.4 s of pattern work** (250 ms inside patterns plus watchdog
start-up for at most 2,000 runs; the worst measured was 369 ms). Live through nginx, a recipe dry run with 40 steps of
`(a|a)*$`: every one `RECIPE_PATTERN_TIMED_OUT`, the run settled within 523 ms of the start call, and the slowest of 12
other requests made meanwhile took 336 ms (median 8 ms).

**Not covered.** The bound is per request, not across requests. Runs are synchronous on the event loop, so someone who
sends many slow requests can still slow the service; the global throttle is the only limit on that. Moving pattern runs
to a worker thread would take them off the loop. A timeout is wall-clock time, so a pattern preempted for most of 100 ms
on an overloaded host is refused too (fail closed; not seen in the loaded runs above).

Why a length limit alone was not enough (one run on hostile text, Node 24; the nested-quantifier check allows all):

| Shape                         | 1,024                        | 4,096 | 100,000 |
| ----------------------------- | ---------------------------- | ----- | ------- |
| Quadratic (`a.*b`, `\s+$`)    | 0.3 ms                       | 5 ms  | 2.8 s   |
| Cubic (`a.*a.*b`, `\s*\s*!$`) | 0.13 s                       | 7.1 s | not run |
| Quartic (`a.*a.*a.*b`)        | over 2 s from 512 characters |       |         |

| Shape                                              | Length that passes 1 s |
| -------------------------------------------------- | ---------------------- |
| `(a\|a)*$`, `(a*)+$`, `(a{1,}){1,}$`, `(\w\|\d)+$` | 25 to 27 characters    |
| `^(a\|a?)+$`, `(a\|aa)+$`                          | 26 and 38 characters   |
| `^a*` repeated 12 times, then `b$`                 | 25 characters          |

## Which policies apply to a terminal command (2026-11-29)

`CommandRiskService` reads only **terminal command rules** (ADR-029): rows with no `capabilityClass`, and `TERMINAL`
rows that have a pattern. Before, it read every active row. The capability seeds have an empty pattern, which matches
every command, so the DENY `deny-process-kill-pid-1` (priority 990) rejected **every ordinary command** as 100/CRITICAL,
and hid the real `curl | sh`, shutdown and `chmod 777` rules behind its name (reproduced on the dev stack through
`POST /agent/commands`). A matching DENY now also decides whatever matched before it; before, a DENY of lower priority
than a matching ALLOW or AUTO_APPROVE did not block (no seeded rule was placed that way).

Seeded rows that apply: the 13 of `policy.constants.ts`, and `catch-all-capability-pending`. After the fix, through the
real route: ordinary commands are `PENDING_APPROVAL`; `pwd`, `git status` and `node --version` are auto-approved; the six
DENY rules reject under their own names. `ls` is **not** auto-approved: the nested-quantifier check refuses the
`auto-approve-ls` pattern, so it never runs (left as it is; it fails safe).

**Unclear intent, left in place.** `catch-all-capability-pending` has no class, so ADR-029 makes it a command rule, but
it is seeded with the capability rules and worded for them ("anything not matched by class-specific policies"). It is an
ALLOW: it cannot deny or approve. Its one effect on commands is a floor of risk 40 / MEDIUM, `pwd` included, and its
name as the matched policy of unmatched commands. The capability path never reads it (it queries one class at a time).

## SAML sign-in verification (2026-11-29)

Before this change the callback trusted whatever key the response carried, never compared
`acceptedFingerprintsSha256`, and never checked the digest: a response signed with the caller's own key, or a genuine one
with its NameID rewritten, was accepted. Now every one of these must hold, or the answer is 401
`SAML_VERIFICATION_FAILED` with the reason in the `SamlService` log line only:

| Check                                                                                 | Reason when it fails                |
| ------------------------------------------------------------------------------------- | ----------------------------------- |
| Response and assertion name the saved `expectedIssuer`                                | `missing_issuer`, `issuer_mismatch` |
| The organization saved at least one fingerprint                                       | `no_trusted_certificate_configured` |
| One readable, wrapping-proof shape (below)                                            | `unsupported_response:<what>`       |
| The key arrives as an X509 certificate (a bare public key is refused) with an RSA key | `certificate_invalid`               |
| SHA-256 of that certificate is a saved one                                            | `certificate_not_trusted`           |
| `SignedInfo` is signed by it (RSA-SHA256)                                             | `signature_invalid`                 |
| `DigestValue` is the SHA-256 of the assertion with its `Signature` cut out            | `assertion_digest_mismatch`         |

The shape: strict XML (`saml-strict-xml.utility.ts`: no comments, CDATA, DOCTYPE or processing instructions, no `<` or
`>` in an attribute value, one root), one `Assertion`, one `Signature` directly inside it, one `Reference` naming that
assertion's unique `ID`, only the enveloped-signature and exclusive-C14N transforms, one `NameID` under
`Assertion > Subject` without entities. NameID and attributes are read from the digested bytes only.

Fingerprints are accepted with colons, spaces and capitals and stored as 64 lower-case hex characters. **Organizations
that saved none are refused until they save one**; `POST .../sso/metadata` still accepts a body without any.

**Limits, stated plainly.**

- There is **no XML canonicalization**. The bytes are checked as received, so only a response that already arrives in
  the signed form passes. **No real identity provider (Okta, Entra, Auth0) has been verified**; expect
  `signature_invalid`, `assertion_digest_mismatch` or `unsupported_response` from one that reformats on the wire, signs
  only the `Response`, or signs both. That is fail closed. Production SSO needs a maintained SAML library.
- `NotOnOrAfter`, audience, recipient, `InResponseTo` and replay are **not checked**. **Nothing may create a session
  from this callback** until they are. Nothing does today.

Live (dev stack through nginx, 2026-11-29): a forged response to an SSO-enabled organization with no saved fingerprint
answered 401 in 61 ms with `reason=no_trusted_certificate_configured`. Cost: 0.15 ms for a genuine response, about 40 ms
for 1 MB of hostile XML (service function, not through HTTP; the HTTP body limit is about 100 kB).

## Account deletion (2026-12-12)

Auth publishes `user.deleted` when it hard-deletes a user, and again at +1h and +24h with the same `eventId` (`round` 1, 2).
agent-service has one durable queue and one subscriber (`AccountDeletionConsumer` -> `AccountDeletionService.handle`).

1. Redis, before the rows that name its keys: the channel inbox, the remote-trigger idempotency keys (glob-escaped `SCAN`),
   each command batch's output and cancel keys, a revocation mark per removed device.
2. Database, children first, batches of 500: terminal commands; devices with refresh tokens, routines and routine secrets;
   remaining routines and secrets; local repos, file-watch events, runner credentials, sessions; pairing and device-code
   requests the user approved; capability invocations (and the `reviewedBy` stamp on others' rows is nulled); recipe steps,
   runs, recipes; activity memory; agent suggestions; marketplace installs (listing counters go down) and the user's listings;
   then the organizations (below).

Kept: organizations with other members (only the user's membership goes, and ownership is handed over, see below), and
other users' installs of a deleted listing. There is no websocket gateway or in-memory per-user state to close. Any failure,
and the 2,000-turn cap, throws, so RabbitMQ retries (5, 10, 15 s, then dead letter) and the +1h and +24h rounds repeat it; a
second run deletes nothing and succeeds.

### Organizations when a member is deleted: ownership is handed over (2026-12-12, ADR-293 addendum)

Last step of `AccountDeletionService.handle`, after the rest of the data: `OrganizationHandoverRepository.takeOrganizationIds`
lists the user's memberships (batches of 500) and `leave(organizationId, userId)` runs **one transaction per organization**:

1. `SELECT ... FROM "organizations" WHERE "id" = ? FOR UPDATE` (the row lock; a concurrent `addMember` holds a key-share lock
   on the same row, so it waits too). No row: nothing to do.
2. No membership for the user: nothing to do. This is what makes the +1h and +24h rounds, a broker retry and a second replica
   harmless: the first run removed the membership, so the next finds nothing and promotes nobody.
3. Nobody else in the organization: delete it with its policy and members (cascade), its `AccessPolicy` rows (`orgId`, no
   foreign key) and the `orgId` on devices.
4. The user is OWNER and no other OWNER stays: promote the **longest-standing ADMIN**, else the **longest-standing MEMBER**
   (earliest `OrganizationMember.createdAt`, the membership id breaks a tie so every replica agrees) with a guarded
   `updateMany` (`role != OWNER`), THEN delete the leaving membership, in the same transaction. A co-OWNER means no promotion.
5. Anything else (an ADMIN or MEMBER leaves): delete the membership.

No schema change and no migration (`organization_members.createdAt`, `role` and the unique `(organizationId, userId)` exist).
If no successor can be made OWNER (cannot happen under the lock), the transaction writes nothing and returns `conflict`; the
service throws and the broker retries. Logs carry the event id, round and the counts `organizations`, `organizationPolicies`,
`memberships`, `ownersPromoted`, never a user or organization id. There is no audit table in this service and the log line is
the record. **The promoted member is not told:** a `user.notification_requested` path exists (auth-service sends it) but needs
a new `UserNotificationKind` in shared-types and its text in auth-service, so it is left for a change that owns both.
Organizations that already lost their only OWNER before this change are not repaired.
Specs: `repositories/__tests__/organization-handover.repository.spec.ts` (an in-memory transactional database with a row lock),
`services/__tests__/account-deletion.service.spec.ts`.

## The service must be able to start (2026-12-25)

- **What happened:** the settings routes check permissions with `PermissionGuard`, which needs `EntitlementsModule`.
  agent-service did not register it, so it crashed at start and the release was rolled back. Unit tests and typecheck
  cannot see a missing Nest provider.
- **Now:** `app.module.ts` registers `EntitlementsModule` (no new global guard), and `src/app/__tests__/app-di.spec.ts`
  builds the real AppModule. A new module, guard or provider that cannot be resolved fails that test, not the release.
- **Without `INTER_SERVICE_AUTH_TOKEN`** the service still starts; the permission lookup is refused, so the guard denies.
