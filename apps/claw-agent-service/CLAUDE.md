# Claw Agent Service — Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Desktop agent runtime microservice for the ClawAI platform. Manages local agent sessions, terminal command approval flows, repository awareness, and filesystem events. Runs on port 4015 with its own PostgreSQL database (claw_agent).

## Tech Stack

- Runtime: NestJS 11 with TypeScript (strict mode)
- Database: PostgreSQL with Prisma ORM (claw_agent database)
- Cache: Redis (ioredis) — session state
- Messaging: RabbitMQ (amqplib)
- Scheduler: @nestjs/schedule — cleanup expired commands/sessions
- Validation: Zod
- Auth: JWT via @claw/shared-auth (user endpoints) + AgentKeyGuard (agent endpoints)
- Logging: nestjs-pino structured logging

## Architecture

Controller → Service → Repository (data access)
→ Manager (background cleanup, atomic transitions)

## Owned Tables

- AgentSession
- TerminalCommand
- LocalRepo
- FileWatchEvent
- Device (Phase A)
- RefreshToken (Phase A)
- PairingRequest (Phase A)
- DeviceCodeRequest (Phase A)
- AccessPolicy (Phase B)
- ScheduledCommand (COMMAND or PROMPT routine; `deviceId` null for PROMPT, F099)
- RoutineSecret (F099 step 2: AES-256-GCM ciphertext per routine secret; the value is write-only)
- RunnerCredential (F100: SHA-256 of a runner token; the token itself is never stored)

**Routine secrets (F099 step 2, ADR-142).** `RoutineSecret` rows hold ciphertext only (AES-GCM, `ENCRYPTION_KEY`,
random nonce, AAD = routineId+userId+name). Every query is scoped by routine AND owner; a foreign routine is the
same 404 as a missing one. A value is never returned, logged, put in an error or an event, or stored on a job:
it is decrypted in exactly two places, `RoutineSecretService.resolveForRun` (handed to the runner in the `claim`
response, only when the routine grants the run: WEBHOOK runs need `webhookSecretsEnabled`) and
`redactRunOutput` (scrubbed from stdout/stderr on completion). Never add a route that returns a value, never log
one, never pass one to a prompt. `terminal_commands.routineId|routineRunSource` say which routine and what fired it.

`ScheduledCommand.webhookEnabled` (default false) + `webhookSecretVersion` back the F099 routine webhook:
the secret is derived from `ENCRYPTION_KEY` + routine id + version (never stored); the receiver
(`POST agent/routines/webhook/:routineId`, `@Public()`) verifies the HMAC before it claims the
rate window, never reads the body into the prompt, and answers one 401 for every unusable routine.

## Key Environment Variables

- AGENT_DATABASE_URL
- AGENT_PORT (default: 4015)
- REDIS_URL, RABBITMQ_URL, JWT_SECRET, ENCRYPTION_KEY
- AGENT_ACCESS_TTL_SECONDS (default 900), AGENT_REFRESH_TTL_DAYS (default 30),
  AGENT_PAIRING_TTL_SECONDS (default 120), AGENT_DEVICE_CODE_TTL_SECONDS (default 900),
  AGENT_REFRESH_GRACE_SECONDS (default 15)

## Authentication Dual Mode

- User-facing endpoints: JWT via @claw/shared-auth AuthGuard
- CLI pairing & auth: public + body-bound Zod DTOs (see /auth/pair/_, /auth/device-code/_, /auth/refresh)
- Agent runtime endpoints (heartbeat / commands / events): @Public() + @UseGuards(CompatAgentGuard)
  — tries DeviceAccessGuard first (device JWT), then AgentKeyGuard (legacy sessionKey).
  Legacy responses carry Deprecation + Sunset headers.
- Scope enforcement (Phase B): @RequireScopes(DeviceScope.SHELL_EXEC) applied to
  /commands/pending and /commands/:id/complete; DeviceScope.SESSIONS_READ applied to
  /sessions/attach. ScopeGuard is permissive when deviceContext is absent (legacy path).
- **Runner routes (`agent/runners/heartbeat|claim|jobs/:commandId/complete`) use
  `RunnerTokenGuard` only** — the runner token from registration/rotation. Never add
  CompatAgentGuard there: a device token or session key must not claim runner jobs (F100).
  The heartbeat body (`{ agentVersion?, platform? }`, optional) is a self-reported record for
  the owner, written in the same update as the heartbeat; never authorise anything from it.
  The F100 runner policy (ADR-142) is staged: `runnerPolicyMode` defaults to `off`, `report` never
  rejects, `enforce` rejects only a definite violation of a set constraint, and ANY policy read
  error fails OPEN. Never fail it closed, and never add the runner fields to `EffectivePolicy`
  (the extension parses it strictly).
- CompatAgentGuard bridges device tokens to agentSession by reading sessionId from
  query / body / path (/sessions/:id) so existing session-scoped controllers keep working.
- **Organizations (`agent/organizations/*`) are gated by org membership, not RBAC.** Every
  fleet/SAML service method calls `OrganizationAccessService.requireMember` (reads) or
  `requireAdministrator` (writes, device matrix) with the caller's id. Non-members —
  platform admins included — get 404; only an OWNER grants OWNER; re-adding a member is 409.
  A new org endpoint that skips this is REQ-SEC-001 again. See `context/permission-map.md`.

## Pending password change (ADR-265, 2026-12-03)

Device, legacy session-key and runner guards call `assertNoPendingPasswordChange(userId)` (403
`PASSWORD_CHANGE_REQUIRED`). `CompatAgentGuard` rethrows it: turned into 401, a device would pair again for nothing.
A new guard here that admits a credential does the same.

## Credentials stay here and end with the account (ADR-269, 2026-12-03)

- A device access token (desktop or mobile) is signed with its own key derived from `JWT_SECRET`, never `JWT_SECRET`:
  sibling services check only the signature. A new token class gets its own context string.
- A banned, suspended, deactivated or deleted account loses devices, refresh tokens, sessions and runner tokens
  (`AccountStandingService`, at refresh and every 60 s). A new long-lived credential table is added to
  `AccountCredentialRepository` in the same change.
- auth-service's answer unknown: refresh is 503, the sweep revokes nothing. Never read unknown as allowed or blocked.

## Phase B — Policy Engine

- AccessPolicy table with PolicyKind (ALLOW, DENY, AUTO_APPROVE) + RiskLabel (LOW, MEDIUM,
  HIGH, CRITICAL). 13 default policies seeded at startup.
- CommandRiskService scores every createCommand: heuristic base score + highest-priority
  policy match. DENY → REJECTED + blockedByPolicy. AUTO_APPROVE → APPROVED + autoApproved.
- New event: agent.policy_violated (published on DENY).
- Commands read only rules with no capability class, plus `TERMINAL` rules with a pattern (never the other capability
  rows, whose empty pattern matches everything: that rejected every command until 2026-11-29). A matching DENY always
  decides.
- Default policies in src/common/constants/policy.constants.ts (admin-editable later).

## Commands

npm run dev # Start with hot reload
npm run build # Production build
npm run typecheck # TypeScript type check
npm run test # Run unit tests
npm run migrate:dev # Create and run migration

## Docker Rebuild Procedure

docker stop claw-agent-service
docker rm claw-agent-service
docker rmi claw-agent-service
./scripts/claw.sh service:rebuild agent-service

## Capability Framework (Phase E flagship — added 2026-04-26)

In progress; backbone files landed in this session, full implementation tracked in `docs/15-ai-context/desktop-agent-flagship-implementation-progress.md`.

Files added so far:

- `prisma/contract.prisma` — `CapabilityInvocation` model + 5 new enums + `AccessPolicy` extensions (additive)
- Its tables are part of the service baseline in `prisma/migrations/app/`
- `src/common/enums/capability-{class,operation,blast-radius,reversibility,invocation-status}.enum.ts`
- `src/common/constants/capability.constants.ts` — risk weights, thresholds, expiry/timeout defaults, dual-write env flag
- `src/common/constants/capability-policy.constants.ts` — 18 default `AccessPolicy` seeds for FILESYSTEM + PROCESS + catch-all (more added per stream)
- `src/common/types/recipe-parser.types.ts` — RecipeToken / RecipeParserCursor / RecipeExpressionContext extracted types
- `src/modules/agent/types/capability.types.ts` — CapabilityDescriptor, RiskAssessment, UndoPlan, Lineage, PaginatedCapabilities
- `src/modules/agent/services/capability-risk.service.ts` + `capability.service.ts` + `command-risk.service.ts` (dual-write)
- `src/modules/agent/managers/capability-approval.manager.ts` + `capability-expiry-sweeper.manager.ts`
- `src/modules/agent/repositories/capability-invocation.repository.ts`
- `src/modules/agent/controllers/capability.controller.ts` + `capability-cli.controller.ts`
- `src/modules/agent/dto/{propose,complete,list-capabilities-query,reject,cancel,rollback}-capability.dto.ts`
- `src/modules/agent/services/__tests__/capability-risk.service.spec.ts` — 16 unit tests, all green
- `src/modules/recipes/dto/recipe-dsl.dto.ts` — Zod schema for recipe DSL
- `src/modules/recipes/types/recipe.types.ts`
- `src/common/utilities/recipe-expression.utility.ts` — safe expression evaluator (NOT eval / vm)
- `src/common/constants/recipe.constants.ts`

Existing terminal-command flow unchanged. Dual-write to CapabilityInvocation gated by env `CAPABILITY_DEPRECATED_TERMINAL_COMMAND_DUAL_WRITE` (default true) — flip to false after 4-week soak.

Stream 10 status: **landed and validated end-to-end**. Migration applied, typecheck/lint/test green, Docker rebuilt and healthy, `qa/test-stream-10-capability-framework.sh` 28/28 passing.

Stream 11 status: **FILESYSTEM CLI provider landed** (`agent-cli/src/capability-providers/filesystem/index.js`). 8 operations + traversal protection + undoPlan capture. Smoke-tested locally; cross-OS smoke against real hardware deferred.

Stream 12 status: **PROCESS CLI provider landed** (`agent-cli/src/capability-providers/process/index.js`). 4 operations + cross-OS process listing via `tasklist`/`ps`. Smoke-tested locally.

Stream 13 status: **Recipe CRUD landed** — Recipe / RecipeRun / RecipeRunStep schema, `recipes/` NestJS module (controller + service + repo + 8 unit tests), `qa/test-stream-13-recipes-crud.sh` 16/16 passing. Recipe RUNNER orchestration deferred (event-driven design needs review).

Remaining for next sessions:

1. Cross-OS smoke of the agent-cli capability-runner + FS/PROCESS providers against paired real devices.
2. Stream 13 — recipe runner orchestration manager.
3. Streams 20–24 capability providers (browser/screen/clipboard/application/audio).
4. Stream 30 Tauri shell; 31–32 UX; 40–42 fleet/intelligence/marketplace; 50 QA harness; 60 runbooks.

## Organization policy: plugin marketplaces (F081, 2026-10-01)

`policy/effective` now carries `allowedPluginMarketplaces` (NULL column = omitted = no opinion, `[]` = none allowed). Cross-organization merge is an intersection of listing organizations only, compared in the extension's form (trimmed, trailing `/` and `\` removed). Guide: `docs/04-backend/service-guide-agent.md` (Organization guardrails).

**Write validation (ADR-235, 2026-11-28).** Entries are `https://…`, `git+https://…#ref` or an absolute folder, only forms the extension's `marketplaceLocation` resolves (and stricter than it); `http`, credentials, `..`, roots, hidden characters and relative paths are 400s with a `PLUGIN_MARKETPLACE_*` code. At most 20 entries x 512 characters (stricter than the extension's 100 x 2048 so the field fits the 100 kB JSON limit; a spec pins it). Stored normalized and unique. Never loosen this to accept a source the extension cannot resolve, and never rewrite an entry beyond trim and trailing separators: the extension compares exact strings. The extension's copy of the format lives in `src/modules/fleet/__fixtures__/extension-organization-policy.contract.ts`; refresh it from the extension, not by hand.

## Prompt routine cron (F099, 2026-10-01)

PROMPT routines accept `cron` (UTC, five fields, at most every 5 minutes) XOR `intervalMinutes`. Parser: `src/common/utilities/cron-expression.utility.ts`; scheduler advances via `SchedulerManager.nextRunFor`. Guide: `docs/04-backend/service-guide-agent.md`.

## Device sign-in route budgets (rules/58, ADR-147, 2026-10-02)

`modules/auth-rate-limit/` holds `@AgentAuthRateLimit(policy)` + guard + Redis fixed
windows (`RedisService.incrWithTtl`, now one atomic Lua call returning count + ttl).
Import `AuthRateLimitModule` into any module whose controller uses the decorator.

- pair/init: `PAIR_INIT_RATE_LIMIT_PER_MINUTE` per IP. pair/poll: one poll per
  `PAIR_POLL_MIN_INTERVAL_MS` per pairing code (429 + `Retry-After: 1`; the extension
  polls every 2 s). device-code/create 10 / min, refresh 60 / min, SSO callback
  30 / min per IP. device-code/token keeps its own `slow_down`.
- Keys `agent:auth:rl:<policy>:<ip|pairing-code>:<hash>` (SHA-256). Fails CLOSED on a
  Redis error, a 250 ms timeout or a malformed reply (`incrWithTtlStrict`): 503
  `AUTH_RATE_LIMITER_UNAVAILABLE` + `Retry-After: 30` (ADR-230). 429 body code `RATE_LIMITED`.
- nginx: `location /api/v1/agent` has the `agent_api` zone (300/min per address, burst 100).
- IP = `resolveClientAddress` from `@claw/shared-auth` (via `resolveClientIp`): X-Real-IP
  only when the peer IS nginx, never because the peer is private (rules/58 item 3).

## Mobile device token class (F097, 2026-10-01)

`devices.tokenClass` (`device` | `mobile`). A mobile token (scopes `runs:read|approve|cancel`) reaches ONLY the ten
`agent/mobile/*` routes: `@MobileRoute()` is the allow-list and `DeviceAccessGuard` is the single choke point (default
deny, 403). Signed with a key derived from `JWT_SECRET`, never `JWT_SECRET` itself. Adding a phone route means adding
it to `MOBILE_ROUTES` in `mobile-token-route-inventory.spec.ts`. See ADR-144 and
`skills/pair-and-use-a-mobile-device-token.md`.

## Internal routes need the service token (security audit 2026-11-27, rules/68)

Every controller under `internal/...` here has a class-level `@UseGuards(ServiceTokenGuard)` (`@Public()` only lifts the
user JWT), and every call this service makes to another service's internal route sends
`Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`. The repo test `tools/__tests__/internal-controllers-guarded.test.mjs`
fails on an unguarded internal controller. An anonymous call to a sibling's internal route now gets 401.

## Hostile text is read in linear time (2026-11-29, rules/69)

A regex that is retried from every position of a run (an end-anchored `[...]+$`, a `.*`, `[^x]*` or `[\s\S]*?` before a
closer that may be missing, a `\s*` that crosses lines) costs the square of the text, or the cube. The text here is
anyone's: a signed-in user's proposal (up to the 100 kB JSON body), a posted SAML response (a public route), a marketplace
listing's steps. So these are forward scans, never patterns, and each has a spec that compares the old pattern with the new
code on thousands of small generated texts and times 200,000 hostile characters (budget 500 ms):

- **Policy pattern check** (`compilePolicyPattern`): `common/utilities/nested-quantifier.utility.ts`. The old check took
  41 to 55 s on 200,000 `(`.
- **JWT shape in a proposal**: `common/utilities/jwt-shape.utility.ts`, listed in
  `common/constants/capability-content-patterns.constants.ts` (`TextPattern`: anything with a `test`). The card-number
  shape stays one pattern: it is bounded (`{13,16}`) and measured under 5 ms on 200,000 characters of every hostile shape
  tried, so it carries a lint-disable with that reason instead of a rewrite.
- **Trailing slashes** (channel keyring `publicOrigin`, the extension-policy fixture):
  `common/utilities/trailing-characters.utility.ts`.
- **SAML response** (public `POST agent/organizations/:slug/sso/callback`):
  `modules/fleet/utilities/saml-xml-scan.utility.ts`, element spellings in `modules/fleet/constants/saml.constants.ts`.
  It gives the same answers as the seven patterns it replaced, malformed XML included (spec: one digest of the old answers
  on 895,923 generated texts, so no element-matching pattern lives in a test). The rules it keeps: an opening tag ends at
  the FIRST `>` after its name, the first closing tag after that closes the element, a closing tag may use another
  prefix, and an `Attribute` takes the LAST `Name="` of its tag that lets the rest match (the name may hold a `>`).
  A `Name="` candidate asks the one-pass index (`lastTagEndBeforeClosing`), not the text, whether a `>` lies before the
  last closing tag, so thousands of markers and one far `>` cost one search, not one per marker (the first review found
  that search repeated: 1,000,000 characters took 1.3 s, 3,200,000 took 13 s; now 5 ms and 20 ms).
- **Marketplace sandbox terminal checks**: `modules/marketplace/utilities/terminal-shape.utility.ts`
  (`BANNED_TERMINAL_PATTERNS` entries are `{ source, test }`; a finding still prints the old pattern's `source`).

Never put an old pattern back. A new check on text a user, a model or a fetched page controls is a scan helper with a
parity spec, or a pattern with no unbounded `*` or `+` that can be retried from many starts.

**Patterns a person writes** (`~=`, access-policy regexes, policy globs) run only through `runWithinPatternBudget`
(100 ms a run, 250 ms and 2,000 runs a request); regexes and `~=` also stop at 4,096 characters. A refusal
(`PolicyCheckRefusedException`, `RecipeExpressionRefusedError`) is never caught as "no match" and never retried.
`node:vm` is only the timer. The bound is per request: they still run on the main thread.

**SAML** needs a saved certificate fingerprint, a valid signature and a matching assertion digest. There is no XML
canonicalization, and expiry, audience, recipient and replay are unchecked, so create no session from the callback.
See the service guide.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion wipes the user's agent data (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (the ONE subscriber for that pattern; extend it, never add a second).
Auth re-publishes the same `eventId` at +1h and +24h (`round` 1, 2): idempotent, cheap when nothing is left. Scoped by the
event's user id only, batches of 500, children first, a 2,000-turn cap that THROWS so the broker retries 3 times.

Order in `AccountDeletionService.handle`: (1) Redis first, so a retry can still find the rows that name a key: the channel
inbox `agent:channel:inbox:<userId>`, the user's remote-trigger idempotency keys (`SCAN` with the id glob-escaped), then per
command batch the output and cancel keys `agent:cmd:<commandId>:chunks|cancel` (24-hour keys holding command output), then
per device batch a revocation mark; (2) database rows. Hard-deleted: terminal commands, devices with their refresh tokens,
scheduled commands (routines) and routine secrets, sessions with repos, file-watch events and runner credentials, pairing and
device-code requests the user approved, capability invocations, recipes with runs and steps, activity memory entries, agent
suggestions, marketplace installs (each listing's install count goes down) and the user's own listings, the user's
memberships, and organizations the user is the ONLY member of (with policy, members and the org's access policies).

Decisions: an organization with other members is NEVER deleted (their data is not the user's); only the user's membership
goes; when the only OWNER of a shared organization is deleted, `OrganizationHandoverRepository.leave` promotes the longest-standing ADMIN (else MEMBER; createdAt then id) to OWNER in the same row-locked transaction that removes them, and an organization left with no member is deleted with its access policies. Other users' installs of a deleted listing stay (their
recipe is already a local copy). A `reviewedBy` stamp the user left on someone else's capability invocation is set to null
and the row stays. The service has no websocket gateway and no in-memory per-user state (the capability SSE bus is a
filtered in-process stream), so nothing else needs closing. Nothing here holds provider-side grants. Specs:
`modules/account-deletion/**/__tests__`, `infrastructure/redis/__tests__/redis-scan-delete.spec.ts`.
