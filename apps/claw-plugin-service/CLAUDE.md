# Plugin Service

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

Owns the plugin and MCP module: the catalog of first-party and curated plugins, their versions and tool rows, the
users' installs with their tool consents and write-only credentials, the users' own MCP servers, the invoke path that
runs a tool, the invocation audit table, and the admin `PluginSetting` table. Port 4021, database `claw_plugin`, route `/api/v1/plugins`. It does not own chat,
auth or billing data; use service APIs and never cross a database boundary. Chat-service will be the only caller of
`/internal/*` (not routed by nginx).

Design: [plugins-and-mcp-design](../../docs/implementation/plugins-and-mcp-design.md) - decision:
[ADR-171](../../docs/13-adr/adr-171-plugins-are-a-separate-service-with-a-curated-catalog.md) - guide:
[service-guide-plugin](../../docs/04-backend/service-guide-plugin.md) - runbook:
[skills/add-a-catalog-plugin.md](../../skills/add-a-catalog-plugin.md).

## What exists (Batch 1: foundation and read-only catalog)

- `GET /api/v1/plugins/catalog` (`q`, `category`, `cursor`, `limit`, `locale`) and `GET /api/v1/plugins/catalog/:slug`.
  Both need a valid JWT and `Permission.PLUGINS_USE`. Text is localized by `?locale=` or `Accept-Language`, with a
  per-field English fallback. Cards and the detail carry `installed` for the caller.
- Seeded first-party manifests: `web-fetch`, `datetime-and-math`, `weather` (manifests only; adapters come with the
  invoke path). Default `PluginSetting` rows. Both seeders run at boot, are idempotent, and soft-fail (log, do not crash).
- `GET /api/v1/health`.

## What exists (Batch 2: installs, consent, credentials, admin controls)

All install routes need a valid JWT. Reads (`GET`) need `PLUGINS_USE`; writes need `PLUGINS_INSTALL`. The user id
always comes from the JWT; another user's install id answers `404 PLUGIN_INSTALL_NOT_FOUND`.

- `POST /plugins/installs {slug, version?, settings?}` pins a version (the current one by default), fills setting
  defaults, validates settings against the manifest `settingsSchema`, and enforces `allowPlugins` plus
  `maxInstalledPlugins` (`null` unlimited, `0` disabled; `403 PLUGIN_INSTALL_LIMIT {limit, current}`). Duplicate is
  `409 PLUGIN_ALREADY_INSTALLED`; unknown slug `404 PLUGIN_NOT_FOUND`; unpublished or globally disabled
  `409 PLUGIN_UNAVAILABLE`.
- `GET /plugins/installs`, `GET /plugins/installs/mentions` (declared before `:id`), `GET /plugins/installs/:id`,
  `PATCH /plugins/installs/:id {enabled?, settings?}`, `DELETE /plugins/installs/:id` (consents and the credential cascade).
- `PUT|DELETE /plugins/installs/:id/credential`: write-only API key (AES-256-GCM under `PLUGIN_ENCRYPTION_KEY`, AAD
  `userId:installId`, `keyVersion` column). Responses carry `hasCredential`, kind and time only.
- `POST /plugins/installs/:id/consent {toolName, level}`: stores the grant. READ needs none; the level must equal the
  tool's risk; DESTRUCTIVE is stored but the runtime still asks every time. `DELETE /plugins/installs/:id/consent/:toolName`
  revokes it (204, idempotent, owner-scoped). Catalog answers are per user: `private, no-store`, `Vary: Accept-Language, Authorization`.
- Admin (`PLUGINS_ADMIN`): `GET /plugins/admin/catalog`, `GET|PATCH /plugins/admin/catalog/:slug`
  (`globallyEnabled`, `featured`, per-tool `disabledByAdmin`), `GET|PATCH /plugins/admin/settings` (known keys, range
  checked, all-or-nothing). A globally disabled plugin leaves the catalog and its installs read `UNAVAILABLE`.
- `user.deleted` consumer (`modules/account-deletion`) deletes the user's credentials, consents, installs and
  invocations, idempotently (audit in batches first; an admin's name on platform rows becomes a random placeholder; the
  event repeats at +1 h and +24 h). A new table with a user id belongs in `AccountDeletionRepository`, with a test. `plugin_invocations` exists but nothing writes it until the invoke path.

## What exists (Batch 3: user MCP servers, the egress guard and the invoke path)

ADR: [ADR-179](../../docs/13-adr/adr-179-user-mcp-servers-are-ssrf-guarded-and-consent-gated.md). Runbook: [skills/register-an-mcp-server-safely.md](../../skills/register-an-mcp-server-safely.md). Endpoint contract: the service guide.

- `/plugins/servers` (`PLUGINS_MANAGE_OWN_SERVERS`): register (discovery over `initialize` + the MCP tool-list call (tools/list) before anything is stored), list, get, patch (name, switch off or on, per-tool risk, enabled, standing consent), delete, write-only credential, `refresh` and `approve-changes`. Every query is `where { id, ownerUserId }`. Plan caps: `allowPlugins` and `maxUserMcpServers` (`null` unlimited, `0` disabled), the admin setting `userServers.enabled`, and `requireApproval` (a new server then waits in `PENDING_APPROVAL`; the admin routes are not built).
- `POST /plugins/invoke` (`PLUGINS_USE`): one tool call for the JWT user, for a BUILTIN adapter (`web-fetch`, `weather`, `datetime-and-math`), a curated `MCP_REMOTE` entry or one of the user's own servers. Order: duplicate call id, target ownership, plan gate, argument validation, blocked state, consent, rate and concurrency, circuit breaker, `PLUGIN_CALLS` hold with auth-service, run, settle, fence, audit. The answer always says `untrusted: true`. Body and answer are in the service guide.
- `modules/egress`: `SafeEgressManager` is the only code that opens a socket to a host a user or manifest named. Syntax check, DNS here with every answer public, a connection pinned to the checked addresses (all of them, IPv4 and IPv6 interleaved; the socket falls back across them Happy-Eyeballs style inside the connect deadline, never to an unchecked address), no redirects (the page reader follows 3, each re-checked), size and time caps, no caller-set framing headers.
- `modules/mcp-servers`: the MCP client (streamable HTTP, JSON or event-stream answers, a session per call), the snapshot manager that vets and hashes a server's tools, the tool policy (WRITE by default), the review flow (`NEEDS_REVIEW` on a changed hash), the database circuit breaker with a half-open probe, and the credential endpoint builder.
- `modules/runtime`: the target resolver, consent gate, argument validator, per-user limiter, auth-service quota client, the two executors, the result fence, the audit manager and the three adapters.
- The quota client calls auth-service's reservation routes directly: `PLUGIN_CALLS` is not one of the `ReservedFeature` values in `@claw/shared-entitlements` (AI files, web search, web fetch).
- `POST /api/v1/internal/plugins/resolve` and `.../invoke` (`PluginInternalController`, `@Public()` + `ServiceTokenGuard`, `Authorization: Service <token>`): the routes chat-service calls for an `@`-mentioned message. The owner is `userId` in the body; every lookup is scoped by it. `invoke` is the same flow as the JWT route (no `PLUGINS_USE` role check, the plan gate still applies); `resolve` returns the mentioned installs' tools as `plugin_<slug>_<tool>` plus `loop.maxRounds` / `loop.maxCallsPerTurn`. chat-service mints `callId` (`chat-<uuid>`) and sends the surface in lower case.
- `modules/own-servers-chat` ([ADR-184](../../docs/13-adr/adr-184-own-mcp-servers-reach-chat-through-the-pinned-snapshot.md)): the user's own servers inside chat. `resolve` tries a ref id that is not an install as one of the caller's own servers and offers the stored, approved snapshot (no network; `APPROVED`, breaker closed, enabled tools, max 100, text cleaned again; 30 s bounded in-memory cache; 2 s deadline). A server in review or failing, or a failed lookup, becomes the notice `PLUGIN_SERVER_NEEDS_REVIEW` / `PLUGIN_SERVER_UNAVAILABLE`, never an error. `invoke` accepts the same id in `installId` (install first, then the caller's server, else the same 404). `GET /plugins/mentions` merges installs and own servers for the `@` picker.
- `modules/runtime-settings`: reads the admin `PluginSetting` rows the runtime needs; a missing or out-of-range value reads as the seeded default.

- `modules/consent-requests` ([ADR-185](../../docs/13-adr/adr-185-the-in-chat-consent-card-parks-the-turn-on-a-stored-argument-bound-request.md)): the in-chat consent card. A non-READ call that needs a yes stores a `plugin_consent_requests` row (user, call id, **argument hash**, redacted preview, 120 s deadline) and answers `CONSENT_REQUIRED` with its id. `POST /plugins/consent-requests/:id/decision` (JWT user only, `404` for anyone else) is `ALLOW_ONCE`, `ALLOW_CHAT` (WRITE only, 24 h, `plugin_chat_consents`), `ALWAYS_ALLOW` (never for a DESTRUCTIVE tool: deleting asks every time, no stored grant counts) or `DENY`; one conditional update decides, so two answers produce one winner. chat-service waits on `POST /internal/plugins/consent-requests/:id/wait` (bounded DB poll) and resumes the **same `callId`** with `consentRequestId`; `ConsentFlowManager.review` spends the approval in one conditional update bound to user + call + tool + target + hash (no replay, no other user, changed arguments ask again). `PluginInvokeService` takes the flow as an `@Optional()` last constructor argument.

## What exists (OAuth sign-in, events, retention, 2026-12-10)

Contract: the service guide, "OAuth sign-in", "Events", "Retention".

- `modules/oauth`: PKCE S256 sign-in for installs and own servers. The token endpoint is called only through
  `SafeEgressManager`. `OAuthTokensModule` (store, refresh) is separate from `OAuthModule` (routes) so runtime and
  mcp-servers can use tokens without a cycle. The callback is `@Public()` and trusted only through the single-use state
  **and** the browser cookie set at start: keep both. Its query string is scrubbed from the request log.
- `modules/events`: `PluginEventsManager.publish`, best effort. Names are `EventPattern.PLUGIN_*` and payload types are
  in `@claw/shared-types` (`events/plugin-events.types.ts`); audit-service consumes all five. Payloads carry ids and
  codes only; never add arguments, results or anything from a credential.
- `modules/retention`: the 6-hourly sweep of old invocations, consent requests and expired OAuth states.
- The web UI for sign-in is built (`docs/05-frontend/plugins-installs.md`, "Signing in with OAuth"). The curated entry
  view returns `oauth` (addresses, scopes, client id) so the admin form can edit an entry without losing them.

Platform connections (2026-12-23, K1): `modules/oauth-apps` holds the OAuth apps an admin registers (client id plus sealed
secret, token method, extra authorize parameters, one app per slug or shared by a named group; admin routes
`/plugins/admin/oauth-apps`, `hasSecret` only, audited by name). `modules/oauth` now sends the secret on exchange and refresh,
reads MCP authorization discovery (protected-resource metadata, issuer metadata, dynamic client registration, all through
`SafeEgressManager`, sealed per server), checks `iss` on the callback, revokes at the provider on request
(`OAuthTokenManager.revokeAtProvider`) and tells every listener registered with `OAuthSignInListenerRegistry` when a sign-in started from a
connect request ends. An app secret never appears in a response, log, audit row, error or manifest: keep it so. Contract:
[service guide](../../docs/04-backend/service-guide-plugin.md#oauth-sign-in-2026-12-10).

- `modules/agent-tools` (2026-12-23): `GET /plugins/agent-tools` (JWT, `PLUGINS_USE`, `private, no-store`), the read-only tool list of the VS Code coding agent: the caller's installs and own servers with each tool's name, title, description, input schema, risk and whether it is connected. Running a tool stays `POST /plugins/invoke` and its consent flow, so no platform token leaves this service. Plan gate fails closed; text is cleaned again; every read is `where { userId }`. Totals and text lengths are admin settings (`agentTools.*`, read by `RuntimeSettingsManager.loadAgentTools`); only the 64-character native function name is a code invariant. Guide: "The coding agent's tool list".

- `modules/platform-connections` (2026-12-23, K2): `GET /plugins/connections` (every connectable platform with this user's state and tools), `PATCH /plugins/connections/:slug/permissions` (Ask, Always or Never for one tool or one risk class), `POST /plugins/connections/:slug/refresh-tools`, `DELETE /plugins/connections/:slug` (revoke at the provider, then delete the install). Owner is always the JWT user; someone else's slug is 404. "Always" on a DESTRUCTIVE tool, or on the whole class, is refused (`SCOPE_NOT_ALLOWED`): deleting asks every time. Rules live in `plugin_tool_permissions`; effective rule = `utilities/effective-permission.utility.ts`. READ asks once on a connected account (`consent.askBeforeRead`, an admin setting, never a stored permission); a public plugin with no account never asks for READ.
- Platform seeds (K2): 151 remote platforms as data in `admin-curation/constants/platform-seeds/*.seeds.ts`, created by `PlatformSeederService` as disabled drafts (an admin-touched entry is never rewritten). `POST /plugins/admin/curated/publish-ready` ("check and publish", body `slugs` required: a missing or empty list is 400) probes at most `platforms.bulkProbeMaxPerRun` of the picked ready drafts through `McpClientManager` and publishes the ones that answer; a server that asks for a sign-in (401/403) is published sign-in-only. Tools listed only after sign-in are read with the user's own connection (`InstallToolsManager`, `plugin_install_tools`, capped by `platforms.userToolsMax`) and never shared. Risk of a tool: WRITE by default, delete-like names DESTRUCTIVE, send/pay-like names at least WRITE, a server hint only raises (`classify-tool-risk.utility.ts`); READ only for a name a person put in the seed's `readTools` (24 platforms, each cited to the vendor's own page in a comment; the rest stay WRITE). Tools have a stored `local_name` (what the user and model see) and the vendor `name` goes on the wire; a tool-level Ask is a stored row that beats a class Always; withdrawing or changing a tool removes only `ALWAYS` rows; `granted_risk` lapses a grant when the tool's risk rises. Details: the service guide, "Permission rules, names and review fixes".

## What exists (admin curation, ADR-187)

ADR: [ADR-187](../../docs/13-adr/adr-187-admin-curates-the-catalog-and-decides-user-servers-from-the-database.md). Runbook: [runbook-plugin-admin](../../docs/11-runbooks/runbook-plugin-admin.md). Contract: the service guide, "Admin curation".

- `modules/admin-curation` (`PLUGINS_ADMIN`, routes under `/plugins/admin/{curated,servers,rules,audit}`): create, edit (new patch version), switch, soft-delete, preview and health-check curated `MCP_REMOTE` entries; the approval queue for users' servers (`approve`, `reject` with a reason, one conditional UPDATE each); allow/deny rules; the audit log; the curated seeder (13 disabled drafts, written once, never rewritten).
- `modules/host-rules` is a leaf module (database only): `HostRulePolicyManager` is imported by `McpServersService` (user registration) and by the admin module. DENY wins; any ALLOW rule of a type makes it an allow-list.
- Publishing probes the server through `McpClientManager` (so through `SafeEgressManager`) and keeps only tools the server lists under `[a-z0-9_]{1,40}` names, with the server's own schema. A draft is never probed; a draft or `needsVerification` entry cannot be switched on. The probe credential is never stored, logged or audited.
- Approve and reject notify the submitter with `MCP_SERVER_APPROVED` / `MCP_SERVER_REJECTED` over `user.notification_requested` (best effort). A new `UserNotificationKind` needs the auth email kind, the map and 13 copies, plus the frontend text and icon.
- Per-plan gate: `allowedPlanSlugs` on the entry, checked by `InstallPlanGateManager.resolveInstallCap(userId, slugs)`.
- Every admin write calls `AdminAuditService.record` (names, counts, codes only). Specs: `modules/admin-curation/__tests__`, `modules/host-rules/__tests__`.

## What exists (Import: GitHub and upload)

ADR: [ADR-186](../../docs/13-adr/adr-186-plugins-are-imported-from-github-or-an-upload-as-inert-reviewed-documents.md). Module `modules/plugin-import`; routes `/plugins/imports` (contract in the service guide). A source is read into memory, parsed (Claude Code, ClawAI or bare layouts, marketplaces), held as a 30-minute draft and installed only on confirm with the reviewed checksum. **Nothing imported is executed or written to disk.** Rules for anyone touching it: GitHub goes only through `SafeEgressManager` with the two-host allow-list and a pinned commit SHA; archive readers are our own (`node:zlib`), choose the format by magic bytes, and every protection has a spec with a hand-built hostile archive (`__tests__/archive-builders.ts`); manifest JSON goes through `parseHostileJson`; hooks and stdio MCP servers are never run and `.mcp.json` / `hooks.json` are never stored; repositories return outcomes (`ImportInstallOutcome`), services throw `PluginImportError`.

## Layout

| Path                                                                                                                                                                     | What                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `modules/catalog/schemas/plugin-manifest.schema.ts`                                                                                                                      | the strict zod manifest schema; every stored manifest is re-parsed on read             |
| `modules/catalog/{controllers,services,managers,repositories}`                                                                                                           | Controller -> Service (pagination, 404) -> Manager (presenter) -> Repository           |
| `modules/catalog/utilities`                                                                                                                                              | hostile-text check, JSON-Schema subset check, locale resolution, manifest hash, semver |
| `modules/seeding`                                                                                                                                                        | manifests as typed constants, catalog seeder, settings seeder, their repositories      |
| `modules/installs`                                                                                                                                                       | install flow, plan gate manager, settings validator, credential crypto, consents       |
| `modules/admin`                                                                                                                                                          | catalog kill switch and per-tool disables, `PluginSetting` editor                      |
| `modules/account-deletion`                                                                                                                                               | `user.deleted` consumer and its idempotent purge                                       |
| `modules/own-servers-chat`                                                                                                                                               | own MCP servers in chat: resolve offers, `@` picker rows, bounded cache                |
| `modules/runtime`                                                                                                                                                        | invoke path: target, consent, limits, quota, executors, fence, audit, the 3 adapters   |
| `prisma/migrations/20261013180000_plugins_init`, `20261014090000_plugin_installs`, `20261014180000_mcp_servers_and_invoke`, `20261210120000_plugins_oauth_and_retention` | additive migrations; a fresh database must always get its tables                       |

## Constraints that bite

- **The seeder never writes `status`, `globallyEnabled`, `featured` or a tool's `disabledByAdmin`.** Those are the
  admin's. Descriptive fields and the manifest are the repository's.
- **A manifest is hostile input.** Parse it with `parsePluginManifest` (size guard, then the schema). Never read
  `manifest` JSON from the database as if it were typed.
- **`network.hosts` is the only egress a BUILTIN adapter gets**; `publicWeb` is for the page reader behind the
  resolver guard only, and the schema refuses it for MCP manifests.
- **Native tool names are `plugin_<slug>_<tool>` and must fit 64 characters**; the schema checks it.
- **Zod enums use the local enums in `common/enums`** (the same strings as the Prisma enums) so nothing needs
  `z.nativeEnum(undefined)` in a dev container whose `dist/generated/prisma` is stale.
- **Config lives in `PluginSetting`**, not env. Only port, database URL, auth URL, service token and JWT secret are env.
- **Persian text needs the zero-width non-joiner (U+200C)**: it is allowed in manifest text; every other zero-width,
  bidi and control character is rejected.
- **Credentials never leave.** No response, log line or error carries a secret or its ciphertext; the install query
  selects the credential's kind and time only. `PLUGIN_ENCRYPTION_KEY` is checked at boot (64 hex characters, not all
  zeros); a wrong key orphans stored credentials. Request bodies named `value` or `credential` are redacted in logs.
- **Every install query is `where { id, userId }`.** Never read the owner from anything but the JWT.
- **The cap is enforced inside the insert transaction** (per-user advisory lock); do not move it back to a
  count-then-create in the service.
- **The only decrypt path is `CredentialCryptoManager.open`**, called by the code about to attach the secret to one outbound request to that server's own URL. It returns `null` for a moved or tampered row. Never put the headers object in a log line or an error.
- **SSRF refusals of a user's OWN server URL are reported (ADR-233)** by `McpServersService` (register) and
  `McpServerReviewService` (refresh) through `mcp-servers/clients/abuse-signal.client.ts`: only `internalHostOf`
  hosts or `McpFailure.blockedInternal`. Never report a curated server, GitHub import or a model-chosen tool URL.
- **All outbound traffic to a user- or manifest-named host goes through `SafeEgressManager`.** Not `fetch`, not `axios`, not the shared `httpRequest` (its allow-list is for our own services and it does not resolve DNS). A refusal reaches a user only as `MCP_URL_BLOCKED`, `MCP_SERVER_UNREACHABLE` or `MCP_SERVER_REJECTED`; the reason stays in the log. `modules/egress/__tests__/ssrf-pentest.spec.ts` is a release gate: never weaken a case to make a change pass.
- **A server's tools are hostile until the owner says otherwise.** Names, descriptions and schemas are vetted and hashed; every tool starts as WRITE; server hints never lower a risk; a changed hash blocks calls until the exact hash is approved.
- **One open consent card per identical question.** `pending_key` (unique, set only while PENDING, cleared on decide/expire) is how `ConsentRequestsRepository.open` dedupes across call ids; any new path that closes a request must clear it, and the caller must resume with the returned row's `callId`.
- **Import errors are always coded.** A reader/parser crash becomes `PARSE_FAILED` (422), a NUL byte `CONTENT_INVALID`, multer's 413 `FILE_TOO_LARGE`, GitHub's limit 429 + `Retry-After`. A zip symlink is refused whatever host the zip names; a root `SKILL.md` is a one-skill plugin.
- **`CONSENT_REQUIRED` holds nothing and writes no audit row**, so the same call id can come back with `userApproved`. A tainted turn asks for every non-READ call, whatever was granted, and for a READ call that could carry text to somebody else (a URL or free-text argument sent outside; `mayCarryTextOutside`) even on a connected, granted account, unless the seed says the platform itself is the only recipient (`readTools` minus `outsideReadTools`); unknown means ask.
- **Vitest runs without decorator metadata here**, so a missing provider is invisible to the specs. After touching a module, compile and boot the module graph once (the recipe is in the runbook).
- **The `PLUGIN_CALLS` hold is keyed by the call id** (`plugin-call:<callId>`) and settled on every path: consume on `OK`, release on anything else. No answer from auth-service means the tool does not run.
- **Regexes over hostile input must be linear** (HTML, SSE, tool results). `html-to-text.utility.spec` times pathological pages.
- Tests run under Vitest with the `unplugin-swc` plugin. If Windows Smart App Control blocks the swc binary, run the
  specs with a swc-free config (esbuild with `experimentalDecorators`); the specs build their providers with `new`.

## Tool names are trimmed with a loop (2026-11-29)

`toLocalToolName` trims underscores with `trimChars` (`common/utilities/trim-chars.utility.ts`), not `/^_+|_+$/g`:
the regex is quadratic on a long run that does not reach the end (200,000 underscores took 16 s). The name is cut
to `LOCAL_TOOL_NAME_MAX` first today, so a real server cannot hit it, but the loop does not depend on that.
`modules/mcp-servers/utilities/__tests__/to-local-tool-name-linear.spec.ts` compares it with the old code.

## Every byte path is scanned (2026-12-03, rule 73, ADR-264)

Owner order: every byte anyone can hand us is scanned by ClamAV plus the multi-check pipeline, 100 percent. This service
carries no scanner ([rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) item 3): it asks
file-service, `POST /api/v1/internal/files/scan` (service token, nothing stored, at most 15 MB decoded), through
`plugin-import/clients/file-scan.client.ts`. `FILE_SERVICE_URL` is the shared `.env` value (default `https://file-service:4006`);
nothing new in `.env`.

| Entry point                              | Bytes                                                                                                                  | Scan site (before any reader or parser)                                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /plugins/imports/preview/upload`   | the raw `.zip` / `.tgz` (5 MiB)                                                                                        | `PluginImportService.previewUpload` -> `ImportScanManager.assertArchiveClean`, after the plan gate and before `readArchive`. ClamAV opens the archive, so entries are covered without unpacking anything. Scanned under a neutral name chosen from the MAGIC BYTES (`plugin-archive.zip`, `.tgz`, `.bin`), never the user's file name |
| `POST /plugins/imports/preview/github`   | every file fetched from the repository (<= 150 text files)                                                             | `PluginImportService.previewGithub` -> `ImportScanManager.assertFilesClean`, before `parsePluginBundle`; scanned as `plugin-file.txt` / `text/plain`, 4 at once, the first bad verdict stops the rest                                                                                                                                 |
| `POST /plugins/imports/:draftId/confirm` | none: it installs the stored draft, whose bytes were scanned when the draft was made and whose checksum is re-verified | no new scan                                                                                                                                                                                                                                                                                                                           |

Rules for anyone touching it:

- **Fail closed.** Only `200 { clean: true }` is CLEAN. A 422 or `clean: false` is `FILE_SECURITY_CHECK_FAILED` (422); a
  timeout, a refused connection, a 401/404/5xx or an unreadable body is `ANTIVIRUS_UNAVAILABLE` (503). Both stop the
  import, and nothing is extracted, parsed or stored. Never a catch that carries on.
- **Both codes are the ones every upload surface already answers**, so the frontend's existing translated texts apply
  (`mediaUi.uploadRefusal.rejected`, `files.antivirusUnavailable`, mapped in `constants/plugin-import.constants.ts`).
  No new user string.
- **Never log or send a file name, bytes or the error text** of a failed scan (the text can name an internal address).
  The client calls `fetch` behind the shared URL guard (like the quota client), not the shared `httpRequest`, so a call logs
  nothing on success and no parse error text on a refusal. A 422 is a refusal whatever its body; a 413 is a refusal too.
- **Empty bytes are skipped.** file-service refuses an empty body, so an empty fetched file is not sent (one empty file in a
  repository must not make it unimportable) and an empty upload is left to `readArchive` (its `UPLOAD_MISSING` answer, not 503).
- **A refusal outranks an outage** when both are seen in one source. Identical bytes are scanned once: `ImportScanManager`
  remembers CLEAN verdicts by SHA-256 of the bytes (500 entries, 5 minutes, never a refusal or outage, never a name) and shares
  one call between identical files in flight. Archive uploads are not remembered.
- **A new place that reads imported bytes** (another source kind, a re-read on confirm) calls `ImportScanManager` first and
  is added to `tools/__tests__/upload-entry-points-scanned.test.mjs` in the same change.
- Specs: `managers/__tests__/import-scan.manager.spec.ts`, `clients/__tests__/file-scan.client.spec.ts`, and the
  "every byte is scanned before it is read" block of `services/__tests__/plugin-import.service.spec.ts` (an infected or
  unjudged archive is refused with `readArchive` never called and no draft stored).

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Platform connections proof kit (2026-12-23, ADR-324)

Test code only, in `src/modules/__tests__/proof-kit`: a fake sign-in provider, a fake MCP server and `buildProofWorld()`, behind the
real `SafeEgressManager` with an injected resolver and transport. **There is no production switch** that reaches a private address;
never add one. Integration specs sit in `src/modules/__tests__/integration`. Steps:
[skills/connect-a-platform-in-chat.md](../../skills/connect-a-platform-in-chat.md); vendor apps:
[runbook-platform-app-setup](../../docs/11-runbooks/runbook-platform-app-setup.md).

- `modules/connect-requests` (2026-12-23, K3): the in-chat "connect this platform first" card. `GET /plugins/connect-requests?conversationId=`, `POST /plugins/connect-requests/:id/decision {choice: CONNECT|NOT_NOW|NEVER_SUGGEST}` (owner always from the JWT, another user's id is 404), and the service-token routes `/internal/plugins/platforms/candidates` and `/internal/plugins/connect-requests[/:id/wait]`. One open request per user, platform and conversation (`pendingKey`). A request is CONNECTED when the install can run tools (read from the install; `ConnectSignInListener` also hears the OAuth callback). Settings `connections.*` (master switch `connections.autoSuggest`; the wait poll, catalog cache and the browser's card timings, served on `GET /plugins/connect-requests/timing`, are settings too; `connections.listMax` caps the connections screen). A platform that needs no account is never offered as a card. Guide: "Connect requests".

## Run ledger (2026-12-23, K-FIX KA)

`modules/run-ledger` makes a non-READ call run once per user request (key: user, run id, target, tool, ordinal). Rules:
claim before the send and settle after; a replay or unknown outcome is answered, never re-sent; rows hold no arguments;
expiry and waits are `runLedger.*` settings, never constants; a new write path in the invoke service must go through
`guarded` so it is claimed. Guide: [service guide](../../docs/04-backend/service-guide-plugin.md) "The run ledger".

- **Expired claims (N2):** clear them only with `deleteExpiredRunTool(key, now)` (rows expired at the caller's own `now`); never delete a run's rows
  without the expiry condition. The owner row is lengthened by every further call of its loop (`extendOwner`). `runLedger.retentionMinutes` has a
  derived minimum (`retention-floor.utility.ts`: largest stale time + a card lifetime + the longest call, rounded up; 19 today): never lower it.
- **Unknown effect (N4):** a non-READ call that was sent and whose end is not known answers `PLUGIN_RUN_OUTCOME_UNKNOWN` and its claim is kept as
  unknown, never as a failure; a failure that surely came before the send frees the claim. Executors say which with `ExecutionResult.effect`
  (`CallEffect`); `EgressError.sent` is true only once the TLS connection was up.
- **Zero retention (M8):** a consent request opened for a zero-retention call stores no `argsPreview`.
