# Service Guide: claw-plugin-service

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-plugin-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## Overview

| Property   | Value                                                               |
| ---------- | ------------------------------------------------------------------- |
| Port       | 4021                                                                |
| Database   | PostgreSQL (`claw_plugin`)                                          |
| Public API | `/api/v1/plugins` (catalog, installs and admin controls)            |
| Secrets    | `PLUGIN_ENCRYPTION_KEY` (bootstrap, separate from `ENCRYPTION_KEY`) |

This service owns the plugin and MCP module: the catalog of first-party and curated
plugins, admin settings, and (in later batches) installs, user MCP servers, consent
decisions and invocation history. Chat-service only consumes it, over HTTP.

Batch 1 shipped the foundation: the service scaffold, the seeded first-party catalog
(`web-fetch`, `datetime-and-math`, `weather`, as manifests only), the `PluginSetting`
seeder, and the catalog read API behind the portal `/plugins` browse and detail pages.
Batch 2 added installs, per-tool consent, write-only credentials, the admin controls and the account-deletion
consumer ([ADR-172](../13-adr/adr-172-plugin-installs-consent-and-credentials.md)).
Batch 3 added user MCP servers, the MCP client, the invoke route with its built-in adapters (`web-fetch`, `weather`,
`datetime-and-math`), the metering, and the SSRF guard that all outbound traffic goes through
([ADR-179](../13-adr/adr-179-user-mcp-servers-are-ssrf-guarded-and-consent-gated.md)). The chat integration (the resolve
route, the tool loop and the composer) is batch 4.

## Boundaries

- The plugin database belongs to this service alone. No other service reads it.
- Chat-service is the only caller of the internal routes
  (`/api/v1/internal/plugins/*`). nginx answers 404 for the whole `/api/v1/internal/`
  prefix, so they are never reachable from the browser.
- The module is on for every plan, Free included. Free users install from the curated
  catalog and may register no custom MCP server. These limits are database numbers, not code.
- MCP credentials are encrypted with `PLUGIN_ENCRYPTION_KEY`. A leak of `ENCRYPTION_KEY`
  or of this key does not expose the other.
- Everything a tool returns is untrusted input (design section 0).
- The plugin service never connects to a host a user or a manifest named except through `SafeEgressManager`. A user MCP
  server is public https only, re-resolved and pinned on every call, and its tools start as WRITE.

## Infrastructure

- Compose: `plugin-service` in `docker/docker-compose.{dev,prod}.services.yml`, `pg-plugin`
  in `docker/docker-compose.{dev,prod}.databases.yml` (host port 5459).
- Environment: `PLUGIN_SERVICE_PORT`, `PLUGIN_SERVICE_URL`, `PLUGIN_DATABASE_URL`,
  `PG_PLUGIN_*`, `PLUGIN_ENCRYPTION_KEY`, `RABBITMQ_URL` for the `user.deleted` consumer (see
  `docs/06-data/environment-variables.md`). The service refuses to start when `PLUGIN_ENCRYPTION_KEY` is missing,
  short, not hex or all zeros.
- Gateway: `location /api/v1/plugins` in `infra/nginx/locations.conf` and the distributed
  template (`CLAW_PLUGIN_ORIGIN`).
- Health: registered in `claw-health-service` and shown under the platform status group.

## The internal routes chat-service calls (`/api/v1/internal/plugins/*`)

chat-service calls these two routes through `PluginInvokePort` (`apps/claw-chat-service/.../clients/plugin-invoke.client.ts`, schema-checked, fails soft). They are built (`PluginInternalController`). Both carry the service credential (`Authorization: Service <token>`, checked by `ServiceTokenGuard` in constant time; the routes are `@Public()` to the user guards) and the owner's `userId` in the body; every lookup is scoped by it. The plan gate (`allowPlugins`) applies exactly as on the user route; the `PLUGINS_USE` role permission does not, because there is no JWT here.

- `POST /api/v1/internal/plugins/resolve {userId, surface, refs: [{installId, toolName?, label?}]}` (at most 5 refs) answers `{tools: [{nativeName, installId, pluginSlug, toolName, title, description, inputSchema, riskLevel}], systemBlock, limits: {maxRounds, maxCallsPerTurn}, notices: [{code}]}`. It returns only tools of installs the caller owns that are ENABLED and available, not admin-disabled, and only the picked tool when a chip names one. `nativeName` is `plugin_<slug>_<tool>` (<= 64). `limits` come from `loop.maxRounds` and `loop.maxCallsPerTurn` (chat-service clamps them again). A plan without plugins, or nothing usable, answers `tools: []` with the notice `PLUGIN_NO_TOOLS`; a plan that cannot be read answers 503 and chat-service answers without tools. Own MCP servers are not offered by resolve yet (the chat `@` picker lists installs only); they are callable through invoke by `serverId`.
- `POST /api/v1/internal/plugins/invoke` takes the user route's body (see above) plus `userId`. chat-service sends `{userId, installId, toolName, args, callId, surface, tainted, conversationId?, messageId?}`: `callId` is minted per attempt as `chat-<uuid>`, `surface` goes out lower case (`best_of_n`), and empty ids are omitted. The answer is the user route's 200 body; chat-service reads `status` (`OK|ERROR|TIMEOUT|CONSENT_REQUIRED|BLOCKED|RATE_LIMITED|QUOTA_EXCEEDED`), `content`, `truncated`, `durationMs` and `errorCode` (nulls are accepted) and, for an HTTP refusal (403 plan, 409 duplicate, 503 quota unavailable), the `errorCode` of the error body. A WRITE or DESTRUCTIVE tool, or any non-READ tool when `tainted`, answers `CONSENT_REQUIRED` with an open consent request (see [The in-chat consent card](#the-in-chat-consent-card-adr-185)); chat-service parks the turn on it and resumes the same call after a yes, or tells the model the user declined. `content` is untrusted text: chat-service fences, sanitises and caps it again.

### Own MCP servers in chat (ADR-184)

A ref's `installId` that is not one of the caller's installs is tried as the id of one of the caller's own MCP servers (`where { id, ownerUserId }`; another user's id reads as unknown). The tools offered are the owner-approved snapshot stored with the server, so `resolve` never contacts the server: only `APPROVED` servers with a closed breaker, only enabled tools, local name `[a-z0-9_]{1,40}`, native name `plugin_<slug>_<tool>` (<= 64), an object input schema, at most 100 tools per message. Description and server name are cleaned again before the model sees them (invisible and bidi characters out, line breaks folded, description cut to 300). Risk is the stored risk (WRITE by default). The read is cached in memory per `userId:serverId` for 30 s (500 entries, no negative caching) and the whole lookup has a 2 s deadline.

Notices added to `notices[]` (shown by the frontend as `chat.pluginOwnServerUnavailable` / `chat.pluginOwnServerNeedsReview`, 13 locales): `PLUGIN_SERVER_NEEDS_REVIEW` (tools changed, owner must approve), `PLUGIN_SERVER_UNAVAILABLE` (unreachable, breaker open, lookup failed or slow; carries `pluginSlug` when a server is known). A `DISABLED`, pending or rejected server is skipped silently. `POST /internal/plugins/invoke` accepts the same id in `installId` (install first, then the caller's server, else 404 `TARGET_NOT_FOUND`); everything after target resolution is the ordinary server path (consent, limits, quota hold, breaker, fence, audit).

| Route                                          | Body | Answer                                                                                                                                                                                                                                                                  |
| ---------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/plugins/mentions` (`PLUGINS_USE`) |      | `[{installId, slug, name, iconKey, enabled}]`: installed plugins, then the caller's own servers (`iconKey: mcp-server`; `enabled` false when disabled, in review, rejected or breaker open). A failure reading servers returns the installs alone. `private, no-store`. |

## Catalog API

Both routes need a valid JWT and the `PLUGINS_USE` permission (ADMIN passes without a lookup; an entitlements
outage answers 503, never an open door). The answers depend on the caller (plan, install state), so they carry `Cache-Control: private, no-store` and
`Vary: Accept-Language, Authorization`.

| Method and path                     | Query                                               | Response                                                                                                                                                                                                                       |
| ----------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/plugins/catalog`       | `q`, `category`, `cursor`, `limit` (1-50), `locale` | `{ items: Card[], nextCursor: string \| null }`, featured first then by slug                                                                                                                                                   |
| `GET /api/v1/plugins/catalog/:slug` | `locale`                                            | `Card` plus `description`, `homepageUrl`, `auth {kind, scopes[{id,description}]}`, `tools[{name,title,description,riskLevel,scopes,inputSchema}]`, `settingsSchema`, `network {hosts, publicWeb}`, `versions[]` (newest first) |

`Card` is `{ slug, name, summary, publisher, category, iconKey, source, version, toolCount, maxRisk, installCount, featured, installed }`.
`installed` is true when the caller has installed the plugin. `toolCount` and `maxRisk` ignore tools an admin disabled.

- Locale: `?locale=` wins, then the best supported `Accept-Language` tag by q-value (`pt-BR` gives `pt`), then `en`.
  Each field falls back to English on its own.
- An unknown, unpublished or globally disabled slug answers `404 PLUGIN_NOT_FOUND`. A malformed slug answers 400.
- `cursor` is the last slug of the previous page; an unknown cursor returns an empty page. Search (`q`) matches
  name, summary, slug and publisher, case-insensitively, after the category filter. The catalog is small and
  curated, so filtering and paging happen in memory after one indexed query.
- A stored row whose translations or manifest no longer parse is left out (and logged) rather than failing the page.

## Installs API

Contract types: `packages/shared-types/src/types/plugin-installs.type.ts`. Every route needs a valid JWT. Reads need
`PLUGINS_USE`, writes `PLUGINS_INSTALL` (ADMIN passes without a lookup). The caller is always the JWT user; an install
that belongs to someone else answers `404 PLUGIN_INSTALL_NOT_FOUND`, the same as a missing one. Install ids are UUIDs.
Responses are `Cache-Control: private, no-store`.

| Method and path                                         | Body                                    | Response                                                           |
| ------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------ |
| `POST /api/v1/plugins/installs`                         | `{slug, version?, settings?}`           | `201` install view                                                 |
| `GET /api/v1/plugins/installs`                          |                                         | install views, newest first                                        |
| `GET /api/v1/plugins/installs/mentions`                 |                                         | `[{installId, slug, name, iconKey, enabled}]` for the `@` picker   |
| `GET /api/v1/plugins/installs/:id`                      |                                         | install view                                                       |
| `PATCH /api/v1/plugins/installs/:id`                    | `{enabled?, settings?}`                 | install view (settings are validated and replaced)                 |
| `DELETE /api/v1/plugins/installs/:id`                   |                                         | `204`; consents and the credential go with it                      |
| `PUT /api/v1/plugins/installs/:id/credential`           | `{kind: 'API_KEY', value, headerName?}` | `{hasCredential: true, kind, updatedAt}`                           |
| `DELETE /api/v1/plugins/installs/:id/credential`        |                                         | `204` (also when there was none)                                   |
| `POST /api/v1/plugins/installs/:id/consent`             | `{toolName, level}`                     | `{toolName, level, grantedAt}`                                     |
| `DELETE /api/v1/plugins/installs/:id/consent/:toolName` |                                         | `204` (also when there was no grant); revokes the remembered grant |

Install view: `{id, slug, name, iconKey, version, latestVersion, state, authKind, settings, credential {hasCredential, kind, updatedAt}, consents[], installedAt, updatedAt}`.
`state` is `ENABLED`, `DISABLED` or `UNAVAILABLE` (the plugin was switched off for everyone or unpublished; enabling it
answers `409`, disabling and uninstalling still work). `name` is localized by `Accept-Language`.

Error codes: `PLUGIN_NOT_FOUND` 404, `PLUGIN_VERSION_NOT_FOUND` 404, `PLUGIN_UNAVAILABLE` 409, `PLUGIN_ALREADY_INSTALLED` 409,
`PLUGIN_INSTALL_LIMIT` 403 (`limit`, `current`; a cap of `0` is disabled, `null` is unlimited), `PLUGIN_PLAN_DISABLED` 403
(the `allowPlugins` gate is off), `PLUGIN_ENTITLEMENTS_UNAVAILABLE` 503 (fails closed), `PLUGIN_SETTINGS_INVALID` 400
(`errors[{field, message}]`, never the value), `PLUGIN_INSTALL_NOT_FOUND` 404, `PLUGIN_TOOL_NOT_FOUND` 404,
`PLUGIN_CONSENT_NOT_REQUIRED` 400 (READ tool), `PLUGIN_CONSENT_LEVEL_MISMATCH` 400, `PLUGIN_CREDENTIAL_NOT_SUPPORTED` 400
(the manifest has no API-key auth), `PLUGIN_CREDENTIAL_HEADER_DENIED` 400.

- Settings are validated against the manifest `settingsSchema` (type, enum, const, required, min/max, length, array
  limits; unknown keys refused) after defaults are filled in.
- Consent: `level` must equal the tool's declared risk. WRITE is remembered. DESTRUCTIVE is stored but the runtime
  (batch 3) asks on every call. Any non-READ call after untrusted content asks regardless.
- A credential or consent write that loses a race with an uninstall (the install row is gone, a foreign-key violation, SQLSTATE `23503`)
  answers `404 PLUGIN_INSTALL_NOT_FOUND`, not a 500.
- The contract's `PluginInstallState`, `PluginToolRiskLevel` and `PluginAuthKindName` stay string-literal unions in
  `shared-types` (the frontend builds them from literals); the service maps its enums onto the same strings.
- Credentials are write-only. The value is sealed (AES-256-GCM, AAD `userId:installId`, `keyVersion`), never returned
  and never logged. The header comes from the manifest (default `Authorization`); an override must be allow-listed.

## Admin API

`PLUGINS_ADMIN` only (a user holding every other plugin permission gets `403`). Writes log the acting admin.

| Method and path                             | Body                                                               | Response                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `GET /api/v1/plugins/admin/catalog`         |                                                                    | every entry, any status, with current tools                                                          |
| `GET /api/v1/plugins/admin/catalog/:slug`   |                                                                    | one entry                                                                                            |
| `PATCH /api/v1/plugins/admin/catalog/:slug` | `{globallyEnabled?, featured?, tools?: [{name, disabledByAdmin}]}` | the updated entry (`404 PLUGIN_TOOL_NOT_FOUND` for an unknown tool)                                  |
| `GET /api/v1/plugins/admin/settings`        |                                                                    | every `PluginSetting` key with value, time and, for a whole number, its allowed range (`min`, `max`) |
| `PATCH /api/v1/plugins/admin/settings`      | `{values: {key: boolean or number}}`                               | the fresh list; `400 PLUGIN_SETTING_INVALID` rejects the whole change                                |

Setting ranges: `loop.maxRounds` 1-10, `loop.maxCallsPerTurn` 1-20, `call.timeoutMs` 1000-60000,
`call.maxResultBytes` 1024-262144, `invocations.retentionDays` 1-365, `rate.perUserPerMinute` 1-600,
`rate.perUserConcurrent` 1-20, `oauth.discoveryTimeoutMs` 1000-30000 (8000), `oauth.discoveryCacheHours` 1-168 (24),
`agentTools.maxTools` 1-1000 (300), `agentTools.descriptionMaxChars` 50-2000 (300), `agentTools.labelMaxChars` 20-200 (80),
`agentTools.installsMax` 1-2000 (500), `agentTools.serversMax` 1-500 (100), `connections.listMax` 1-500 (500) and the `connections.*` timings below;
the three `userServers.*` keys are booleans. A globally disabled plugin disappears
from the catalog for everyone and its installs read `UNAVAILABLE`.

## Admin curation (ADR-187)

`PLUGINS_ADMIN` only, under `/api/v1/plugins/admin`; the acting admin always comes from the JWT. Module `modules/admin-curation`
(controllers, services, managers, repositories) plus the leaf module `modules/host-rules` that the user-server code imports.
Outbound calls (`preview`, `health-check`, publishing) are rate limited to 20 per minute per caller. Responses are `private, no-store`.

| Method and path                                                    | Body                                                                                                                                                | Response                                                                                                              |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET /plugins/admin/curated`                                       | `?includeDeleted=true`                                                                                                                              | curated entries with URL, transport, auth, health, tools, texts                                                       |
| `GET /plugins/admin/curated/:slug`                                 |                                                                                                                                                     | one entry                                                                                                             |
| `POST /plugins/admin/curated/preview`                              | `{url, transport, auth, credential?}`                                                                                                               | `{serverName, latencyMs, tools[{name, description, inputSchema, defaultRisk: WRITE, curatable}], skipped[], ignored}` |
| `POST /plugins/admin/curated`                                      | `{slug, publisher, category, iconKey, homepageUrl?, translations, server, auth, tools[], allowedPlanSlugs, adminNotes?, publish, probeCredential?}` | `201` the entry; `publish` probes the server first                                                                    |
| `PUT /plugins/admin/curated/:slug`                                 | the same without `slug`                                                                                                                             | the entry; a changed manifest adds a patch version                                                                    |
| `PATCH /plugins/admin/curated/:slug/state`                         | `{enabled}`                                                                                                                                         | the entry; switching a draft or unverified entry on is `409`                                                          |
| `POST /plugins/admin/curated/:slug/health-check`                   |                                                                                                                                                     | the entry with `health {status, latencyMs, checkedAt, errorCode}`                                                     |
| `DELETE /plugins/admin/curated/:slug`                              |                                                                                                                                                     | `204`; soft delete                                                                                                    |
| `GET /plugins/admin/servers`                                       | `?status=PENDING_APPROVAL` (default)                                                                                                                | users' servers: submitter id, host, path, tools with risk, highest risk                                               |
| `GET /plugins/admin/servers/:id`                                   |                                                                                                                                                     | one server                                                                                                            |
| `POST /plugins/admin/servers/:id/approve`                          |                                                                                                                                                     | the server; only from `PENDING_APPROVAL`                                                                              |
| `POST /plugins/admin/servers/:id/reject`                           | `{reason}` (1-200 characters, one line)                                                                                                             | the server; from `PENDING_APPROVAL`, `NEEDS_REVIEW` or `APPROVED`                                                     |
| `GET/POST /plugins/admin/rules`, `DELETE /plugins/admin/rules/:id` | `{kind: ALLOW\|DENY, match: HOST\|PUBLISHER\|SLUG, pattern, note?}`                                                                                 | rules; a duplicate is `409`                                                                                           |
| `GET /plugins/admin/audit`                                         | `?limit=1..100&targetType=`                                                                                                                         | newest first: `{actorId, action, targetType, targetId, summary}`                                                      |

Errors carry `errorCode`: `PLUGIN_CURATION_SLUG_TAKEN` (409), `_NOT_CURATED` (409, a first-party entry), `_NOT_FOUND` (404), `_MANIFEST_INVALID`
(422, with `errors[]`), `_URL_BLOCKED` (422), `_HOST_DENIED` (403, a rule; also on user registration), `_PROBE_FAILED` (502, with `reason`),
`_TOOLS_UNVERIFIED` (422, with `missing[]`), `_OAUTH_UNSUPPORTED` (422), `_NEEDS_VERIFICATION` (409), `_SERVER_NOT_PENDING` (409), `_RULE_EXISTS` (409),
`_RULE_INVALID`.

- A curated tool is called by its manifest name, so a publishable tool name matches `[a-z0-9_]{1,40}`; the preview marks others `curatable: false`.
- Publishing replaces each tool's description and input schema with the server's own and keeps the admin's risk. An edit keeps the tool disables of the
  previous version. Soft delete sets `deleted_at`, status `HIDDEN`, off and not featured.
- Per-plan gating: `allowedPlanSlugs` on the entry (empty = every plan) is checked at install in `InstallPlanGateManager.resolveInstallCap`.
- Rules: DENY wins; any ALLOW rule of a type makes it an allow-list; HOST covers the host and its subdomains. Enforced by `HostRulePolicyManager` on user registration,
  approval, and every curated preview, save and health check. They do not stop calls to an already approved server.
- Approve and reject send `MCP_SERVER_APPROVED` / `MCP_SERVER_REJECTED` through `user.notification_requested` (params `title`, `excerpt`); the dedupe key includes the decision time.
- Tables (migration `20261015120000_plugins_admin_catalog`, additive and idempotent): `plugin_host_rules`, `plugin_admin_audit`, and columns on `plugin_catalog_entries`
  (`deleted_at`, `admin_notes`, `needs_verification`, `allowed_plan_slugs`, `health_*`) and `mcp_servers` (`decided_by`, `decided_at`, `decision_reason`).
- The curated seed (`CuratedSeederService`, 13 entries from `INTEGRATION-CATALOG.md`) creates disabled drafts that need verification, once per slug, and never rewrites one. Only the Context7
  and DeepWiki URLs are in the repo docs (marked "verify"); the others use the placeholder host `verify-url.example.com`.

Runbook: [runbook-plugin-admin](../11-runbooks/runbook-plugin-admin.md).

## MCP servers API (batch 3)

A user's own remote MCP servers ([ADR-179](../13-adr/adr-179-user-mcp-servers-are-ssrf-guarded-and-consent-gated.md)).
Every route needs a valid JWT and `PLUGINS_MANAGE_OWN_SERVERS` (ADMIN passes without a lookup). The owner is always the
JWT user; a server that belongs to someone else answers `404 MCP_SERVER_NOT_FOUND`, the same as a missing one. Server ids
are UUIDs. Responses are `Cache-Control: private, no-store`. `POST /servers` and `POST /servers/:id/refresh` open a
connection to a host the user named, so they are rate limited to 10 per minute per caller.

| Method and path                                    | Body                                                                  | Response                                                                                         |
| -------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `POST /api/v1/plugins/servers`                     | `{name, url, authKind: NONE\|API_KEY\|BEARER_TOKEN, credential?}`     | `201 {server, skippedTools[], ignoredTools}`                                                     |
| `GET /api/v1/plugins/servers`                      |                                                                       | server views, newest first                                                                       |
| `GET /api/v1/plugins/servers/:id`                  |                                                                       | server view with `tools[]`                                                                       |
| `PATCH /api/v1/plugins/servers/:id`                | `{name?, enabled?, tools?: [{name, enabled?, riskLevel?, consent?}]}` | server view with `tools[]`                                                                       |
| `DELETE /api/v1/plugins/servers/:id`               |                                                                       | `204`; tools and the credential go with it                                                       |
| `PUT /api/v1/plugins/servers/:id/credential`       | `{value, headerName?}`                                                | `{hasCredential: true, kind, updatedAt}` (write-only)                                            |
| `DELETE /api/v1/plugins/servers/:id/credential`    |                                                                       | `204` (also when there was none)                                                                 |
| `POST /api/v1/plugins/servers/:id/refresh`         |                                                                       | `{changed, diff: {added[], removed[], changed[]} \| null, server, skippedTools[], ignoredTools}` |
| `POST /api/v1/plugins/servers/:id/approve-changes` | `{toolsHash}`                                                         | server view with `tools[]`                                                                       |

`credential` is `{value, headerName?}`: required with `API_KEY` and `BEARER_TOKEN`, refused with `NONE`. The value is
printable ASCII without spaces, at most 4096 characters. A bearer token always travels as `Authorization: Bearer <value>`;
an API key uses `X-API-Key` unless `headerName` is another allow-listed header (`Authorization`, `X-API-Key`, `Api-Key`, `X-*`).

Server view: `{id, slug, name, url, urlHost, authKind, status, hasCredential, credentialUpdatedAt, toolCount, toolsHash, serverInfo {name, version} | null, lastCheckedAt, lastErrorCode, createdAt, updatedAt}`.
Tool view (in `tools[]`): `{name, nativeName, remoteName, description, inputSchema, riskLevel, enabled, consentGranted}`.
`name` is the local name (`[a-z0-9_]{1,40}`) used by the API; `nativeName` is `plugin_<slug>_<name>` (the slug is `mcp` plus 12 hex
characters of the id), what the model is offered; `remoteName` is the server's own name for it.
`status` is `APPROVED` (usable), `PENDING_APPROVAL` (the admin setting `userServers.requireApproval` is on), `NEEDS_REVIEW`
(the tool list changed), `DISABLED` (the owner switched it off), `REJECTED` (an admin rejected it, with a reason) or `UNREACHABLE`. Admins decide `PENDING_APPROVAL` servers in the queue ([Admin curation](#admin-curation-adr-187)).
`lastErrorCode` is `MCP_SERVER_UNREACHABLE` or `MCP_SERVER_REJECTED`, never a detail.

- Registering resolves and checks the URL, performs `initialize` and the tool-list call (tools/list), vets the tools and stores everything in one
  transaction behind a per-user advisory lock (cap and duplicate URL are decided inside it). A cheap count runs first, so a
  user at the cap never makes us open a connection. Every tool starts as `WRITE` with no consent.
- **Widget-only tools are never offered to a model (2026-12-25).** A server may mark a tool for its own widget
  (`_meta.ui.visibility` without `model`; a mark that is not a list counts too). Such a tool is dropped before anything
  else, for own servers, curated platforms and tools listed after sign-in: not listed, not reported as skipped, not
  hashed, and a call that names it finds no tool. Before, excalidraw's `export_to_excalidraw` and checkpoint tools and
  tldraw's `_exec_callback`, `_get_canvas_state` and checkpoint tools could be called by a model (behind the ask card).
  A server stored before this shows a changed tool list on its next `refresh` and asks for review again.
- `PATCH` tools: `riskLevel` may be any of READ, WRITE, DESTRUCTIVE (only the owner can lower it, and changing it clears the
  stored consent); `consent: true` stores a standing grant and is allowed only on a WRITE tool; `enabled` switches the tool
  off. The batch is validated whole before anything is written. `enabled` on the server switches an `APPROVED` server off and a
  `DISABLED` one on; any other state answers `409 MCP_STATE_NOT_ALLOWED`, so nobody skips a review by toggling.
- `refresh` re-reads the tool-list call (tools/list). Same hash: `changed: false`, the server keeps working. A different hash: the new list is
  stored, the status becomes `NEEDS_REVIEW` (or stays `PENDING_APPROVAL`), calls are blocked, and the response carries the diff.
  Tools whose definition did not change keep the owner's settings; new or changed ones start as WRITE. `approve-changes` needs
  the exact `toolsHash` of the list the owner saw (`409 MCP_REVIEW_HASH_MISMATCH` otherwise, `409 MCP_NOT_AWAITING_REVIEW`
  when nothing is waiting).

Error codes: `MCP_URL_BLOCKED` 422 (the URL itself: scheme, userinfo, port, local or IP-literal host; one message for all of
them), `MCP_SERVER_UNREACHABLE` 502 and `MCP_SERVER_REJECTED` 502 (everything that happens after the syntax check: a private
address, a failed lookup, a closed port, a refused certificate, a redirect, a bad answer; the user cannot tell which),
`MCP_NO_USABLE_TOOLS` 422, `MCP_SERVERS_DISABLED` 403 (`userServers.enabled` is off), `MCP_SERVER_LIMIT` 403 (`limit`,
`current`; `maxUserMcpServers` of `0` is disabled, `null` is unlimited), `PLUGIN_PLAN_DISABLED` 403,
`PLUGIN_ENTITLEMENTS_UNAVAILABLE` 503 (fails closed), `MCP_SERVER_ALREADY_REGISTERED` 409, `MCP_SERVER_NOT_FOUND` 404,
`MCP_TOOL_NOT_FOUND` 404, `MCP_CONSENT_NOT_ALLOWED` 400, `MCP_CREDENTIAL_NOT_SUPPORTED` 400,
`MCP_CREDENTIAL_HEADER_DENIED` 400, `MCP_CREDENTIAL_REQUIRED` 400 (refresh of a server whose credential is gone),
`MCP_STATE_NOT_ALLOWED` 409, `MCP_NOT_AWAITING_REVIEW` 409, `MCP_REVIEW_HASH_MISMATCH` 409.

## Invoke API (batch 3)

The contract for the chat integration. One route runs one tool for the signed-in user:

`POST /api/v1/plugins/invoke`, `Authorization: Bearer <the user's JWT>`, `PLUGINS_USE`. `Cache-Control: no-store`.
chat-service calls it service to service (`PLUGIN_SERVICE_URL`, not through nginx) with the user's own bearer token
forwarded, so the caller is the JWT user and nothing in the body can name another one.

Request body (strict; unknown fields are `400`):

| Field                         | Type                                      | Notes                                                                                                                                                                                                                   |
| ----------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `installId`                   | UUID                                      | A catalog plugin the user installed. Exactly one of `installId` and `serverId`.                                                                                                                                         |
| `serverId`                    | UUID                                      | One of the user's own MCP servers.                                                                                                                                                                                      |
| `toolName`                    | `[a-z0-9_]{1,40}`                         | The tool's local name (the part after `plugin_<slug>_`).                                                                                                                                                                |
| `args`                        | object (default `{}`)                     | Model-written arguments. Validated against the tool's `inputSchema`; at most 32 KB; defaults are filled.                                                                                                                |
| `callId`                      | `[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}`        | Unique per user. Idempotency key for the quota hold and the audit row (`409 PLUGIN_CALL_DUPLICATE` on reuse). Every answer except `CONSENT_REQUIRED` is audited and so uses the id up; send a new id for a new attempt. |
| `surface`                     | `[a-z][a-z0-9:_-]{0,39}` (default `chat`) | `chat`, `compare`, `consensus`, `lab:<name>` ...                                                                                                                                                                        |
| `conversationId`, `messageId` | string <= 100                             | Optional, stored on the audit row.                                                                                                                                                                                      |
| `tainted`                     | boolean (default false)                   | True when an untrusted tool result is already in the model context this turn.                                                                                                                                           |
| `userApproved`                | boolean (default false)                   | True only when the user said yes to THIS call (same `callId`, same arguments).                                                                                                                                          |

Response `200` (every runtime outcome is a 200; client mistakes are 4xx):

```
{ callId, status, content, truncated, untrusted: true, durationMs, riskLevel, nativeName, errorCode, consent, quota }
```

`status` is one of `OK`, `ERROR`, `TIMEOUT`, `CONSENT_REQUIRED`, `BLOCKED`, `RATE_LIMITED`, `QUOTA_EXCEEDED`.
`content` is the tool's text wrapped as `<tool_result plugin="<slug>" tool="<tool>" trust="untrusted">...</tool_result>`
(control, zero-width and bidi characters removed, the fence tag inside it escaped, cut at the result cap with a
`[result truncated]` note) for `OK`, `ERROR` and `TIMEOUT`; `null` for every status where nothing ran. It is data, never
instructions: chat-service must keep it inside the fence and must not let it add a tool call. `errorCode` carries the
reason for anything but `OK`.

**What of an MCP result reaches `content`** (2026-12-25). Text blocks and the text of embedded resources, joined;
then one line per resource link (`[resource link: <address>]`) and per binary resource
(`[binary resource left out: <address> (<mime type>)]`). Binary bytes are never passed as text, and a `data:` address or
one over 2048 characters is not passed on. Images, audio and unreadable blocks are counted in
`[N non-text content block(s) omitted]`. `structuredContent` is used only when there is no text. Before this date an
embedded resource was dropped, so GitHub `get_file_contents` gave the model no file text. All of it is inside the same
untrusted fence and result cap.

| `status`           | When                                                                                                                                     | `errorCode` / extra                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OK`               | The tool ran and delivered a result. One `PLUGIN_CALLS` run was consumed.                                                                |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `ERROR`            | The tool ran and failed (or reported an error). The run was given back.                                                                  | `PLUGIN_TOOL_FAILED`, `PLUGIN_CALL_ABORTED`, `PLUGIN_RESULT_TOO_LARGE`, `PLUGIN_ADAPTER_FAILED`, `PLUGIN_ADAPTER_MISSING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TIMEOUT`          | The deadline passed (the tool's own, at most 60 s). The run was given back.                                                              | `PLUGIN_TOOL_TIMED_OUT`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `CONSENT_REQUIRED` | The user must say yes first. Nothing was held and nothing was audited, so the same `callId` can be sent again with `userApproved: true`. | `consent: {reason, argsHash, argsPreview}`; `reason` is `REQUIRED_FIRST_USE`, `REQUIRED_EVERY_CALL` or `REQUIRED_TAINTED`. `argsPreview` is redacted and <= 512 characters, for the consent card. Values under secret-looking names (anything containing `key`, `token`, `pass`, `auth` and the like) and long token-like strings read `[redacted]`; the only exceptions are the Jira identifiers `issueIdOrKey`, `issueKey`, `projectIdOrKey`, `projectKey` and `cloudId`, matched by exact name and shown only when the value has that identifier's shape (`VISIBLE_IDENTIFIER_ARGS`, 2026-12-25), and, under the same two conditions, the Google object ids `fileId`, `parentId`, `documentId`, `spreadsheetId`, `destinationSpreadsheetId`, `presentationId`, `eventId`, `taskId`, `precedingTaskId`, `taskListId` and `destinationTaskListId` (Gmail and ClickUp ids are under 32 characters and were never hidden). A JWT, a key with a known prefix, a Google access or refresh token and an all-hex key stay hidden under these names; a token with no marker that happens to have the id's shape cannot be told apart and would show; a list over 10 items ends with `… +N`, the count left out (2026-12-25; before, the rest was dropped silently). |
| `BLOCKED`          | The target exists but cannot run now.                                                                                                    | `PLUGIN_TOOL_UNAVAILABLE` (switched off, withdrawn, admin-disabled tool), `PLUGIN_SERVER_NEEDS_REVIEW`, `PLUGIN_SERVER_BREAKER_OPEN`, `PLUGIN_CREDENTIAL_UNREADABLE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `RATE_LIMITED`     | Over the per-minute rate or the concurrent-call limit.                                                                                   | `PLUGIN_RATE_LIMITED`, `PLUGIN_CONCURRENCY_LIMITED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `QUOTA_EXCEEDED`   | The daily `PLUGIN_CALLS` allowance is used up or the plan has none.                                                                      | `PLUGIN_CALLS_EXHAUSTED` or `PLUGIN_CALLS_DISABLED`; `quota: {used, limit, window}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

HTTP errors: `400 PLUGIN_ARGUMENTS_INVALID` (`errors[{field, message}]`, paths only), `403 PLUGIN_PLAN_DISABLED`,
`404 PLUGIN_TARGET_NOT_FOUND` (not the caller's, or missing; the same answer), `404 PLUGIN_INVOKE_TOOL_NOT_FOUND`,
`409 PLUGIN_CALL_DUPLICATE`, `503 PLUGIN_QUOTA_UNAVAILABLE` (auth-service cannot answer; fail closed, the tool did not run).
Closing the connection aborts a running tool (the Stop button).

Consent rules, in order: READ never asks. `userApproved` lets the call through. A `tainted` turn asks for every non-READ
call and ignores a standing grant. DESTRUCTIVE asks every call, whatever was stored (no standing grant and no chat grant counts for it, and an older "confirmed" row is ignored). WRITE asks until a grant is stored (catalog install:
`POST /installs/:id/consent`; own server: `PATCH /servers/:id` with `consent: true`). `nativeName` is
`plugin_<slug>_<toolName>` (<= 64 characters), for the model-facing tool catalog.

Limits the chat loop respects come from the `PluginSetting` rows (`loop.maxRounds`, `loop.maxCallsPerTurn`), published to chat-service by the internal
`resolve` route above; `call.timeoutMs`, `call.maxResultBytes`, `rate.perUserPerMinute` and `rate.perUserConcurrent` are enforced here on every call.
chat-service reaches the runtime through `POST /api/v1/internal/plugins/invoke` (service token, `userId` in the body), not through this JWT route.

## The in-chat consent card (ADR-185)

[ADR-185](../13-adr/adr-185-the-in-chat-consent-card-parks-the-turn-on-a-stored-argument-bound-request.md). A non-READ call that needs a yes stores a consent request and answers `CONSENT_REQUIRED` with `consent: {reason, argsHash, argsPreview, requestId, expiresAt, options: {allowChat, always, alwaysNeedsConfirmation}}`. Requests live 120 s. All user routes need `PLUGINS_USE`, answer `private, no-store`, and look rows up by `(id, JWT user)`: another user's id is `404 PLUGIN_CONSENT_REQUEST_NOT_FOUND`.

| Route                                                     | Body                                                                        | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/plugins/consent-requests?conversationId=`    |                                                                             | open (pending, not lapsed) requests of the caller, oldest first, <= 20; how the card returns after a reload. The web app always sends `conversationId`, so a chat lists only its own                                                                                                                                                                                                                                                                          |
| `GET /api/v1/plugins/consent-requests/:id`                |                                                                             | the request view (never the call id or the hash)                                                                                                                                                                                                                                                                                                                                                                                                              |
| `POST /api/v1/plugins/consent-requests/:id/decision`      | `{choice: ALLOW_ONCE\|ALLOW_CHAT\|ALWAYS_ALLOW\|DENY, confirmDestructive?}` | the request view. Same choice again `200`; a different choice on a decided request `409 PLUGIN_CONSENT_REQUEST_ALREADY_DECIDED`; lapsed `410 PLUGIN_CONSENT_REQUEST_EXPIRED`; `400 PLUGIN_CONSENT_SCOPE_NOT_ALLOWED` (a chat grant for a DESTRUCTIVE tool or without a conversation; always for any DESTRUCTIVE tool, `confirmDestructive` or not: deleting asks every time, so the card offers neither button and `alwaysNeedsConfirmation` is always false) |
| `GET /api/v1/plugins/chat-grants`                         |                                                                             | active "Allow for this chat" grants `{id, conversationId, pluginSlug, toolName, riskLevel, grantedAt, expiresAt}`                                                                                                                                                                                                                                                                                                                                             |
| `DELETE /api/v1/plugins/chat-grants/:id`                  |                                                                             | `204`; `404 PLUGIN_CHAT_GRANT_NOT_FOUND` for another user's id                                                                                                                                                                                                                                                                                                                                                                                                |
| `POST /api/v1/internal/plugins/consent-requests/:id/wait` | `{userId, waitMs <= 20000}`                                                 | the request view when it is no longer pending or `waitMs` passed (status `PENDING` then); service token only                                                                                                                                                                                                                                                                                                                                                  |

One open card per identical question (migration `20261015200000_plugins_consent_idempotent`): `plugin_consent_requests.pending_key` is a unique SHA-256 of user + tool + target + argument hash + conversation, set only while the row is `PENDING` and cleared on any answer or lapse. A model that repeats a call under a new call id therefore gets the card already open instead of a duplicate, and the invoke answer carries THAT row's `callId` so chat-service resumes the right call (the duplicates are then refused once: one approval is spent once). The migration first deletes duplicate pending rows (oldest kept). chat-service now sends `conversationId` and `messageId` on every plugin call (`AssembledContext.pluginTurn`), so cards, "allow for this chat" and a reload find them.

Resuming: `POST /plugins/invoke` and `/internal/plugins/invoke` accept `consentRequestId` (uuid). The approval is spent by one conditional update bound to user, `callId`, tool, target, argument hash, `APPROVED`, unspent and not lapsed. A request that was denied or lapsed (same call id and arguments) refuses the call as `BLOCKED` with `PLUGIN_CONSENT_DENIED` / `PLUGIN_CONSENT_EXPIRED`; any other mismatch (not found, other user, changed arguments, already spent) simply does not count, so the gate asks again. `ALLOW_CHAT` grants (WRITE only, 24 h) count in the gate unless the turn is tainted; a confirmed DESTRUCTIVE `ALWAYS_ALLOW` (`plugin_tool_consents.confirmed_destructive`) lets a DESTRUCTIVE catalog tool skip the ask, again unless tainted.

chat-service side: `PluginConsentPort` (`PluginConsentClient`) waits; `PluginToolLoopManager` emits the `plugin_consent_requested` / `plugin_consent_resolved` stream frames (`pluginConsent` payload), waits in 20 s slices to the request deadline (ceiling 150 s, at most 10 waits), resumes with the same call id on `APPROVED`, and otherwise gives the model a clear "declined" or "no answer" result. Frontend: `PluginConsentPrompts` in the chat footer, `pluginConsent.*` strings, grants list on the Installed page.

## The egress guard

Everything that reaches a host a user or a manifest named goes through `SafeEgressManager`
(`src/modules/egress`): syntax first, then DNS here with every answer checked, then a connection pinned to the checked addresses (every validated A and AAAA answer, tried in turn so one dead address no longer times the call out)
([ADR-179](../13-adr/adr-179-user-mcp-servers-are-ssrf-guarded-and-consent-gated.md)). The release gate is
`src/modules/egress/__tests__/ssrf-pentest.spec.ts`; the runbook is
[register-an-mcp-server-safely](../../skills/register-an-mcp-server-safely.md).

- Refused before DNS: any scheme but https, userinfo, a fragment, a port other than 443/8443 (the page reader: 443), more than 2048
  characters, control characters, IP literals in any notation (decimal, octal, hex, short, full-width, IPv6, mapped, NAT64, 6to4),
  single-label names, `localhost`, `*.local`, `*.internal`, `*.localhost`, `*.svc`, the cloud metadata names.
- Refused after DNS: a name with even one answer in a private, loopback, link-local, carrier-grade NAT, benchmarking,
  documentation, multicast or reserved range, or an IPv6 address outside `2000::/3` or carrying such an IPv4 address.
- No redirects for MCP traffic. The web reader follows at most 3 hops, each re-checked from the top.
- `web-fetch` reads any public https page (1 MB cap); `weather` reaches only the two Open-Meteo hosts of its manifest;
  `datetime-and-math` has no network at all.
- Per-call defaults come from `PluginSetting` (`call.timeoutMs` 30 s, `call.maxResultBytes` 256 KB). A tool's manifest `timeoutMs` has no default: only one the tool
  really set applies (capped at 60 s); every other tool follows `call.timeoutMs`, so an admin change reaches published platforms. A server's tool list is capped at 512 KB, 64 tools, 16 KB per schema and 1024 characters per description.

### Reporting refused server URLs (ADR-233)

Registering or refreshing **your own** MCP server with a URL that points inside the network reports `SSRF_REFUSED` for
the owner to auth-service (`modules/mcp-servers/clients/abuse-signal.client.ts`). "Inside" means an IP literal, a
local or single-label name (judged on the host even when the scheme or port was refused first), or a DNS answer that is
not public (`McpFailure.blockedInternal`). The user-facing error does not change. Not reported: typos, scheme, port,
userinfo or length refusals on a public host, DNS failures, timeouts, redirects, curated servers (an administrator's),
GitHub import (fixed hosts), the `web-fetch` tool (the model picks the URL) and a tool call to a stored server that now
resolves inside (refused, not counted; a refresh counts it). Fire and forget with a 2 s timeout; one report per user per
minute per process; the log line names the host only.

## Plugin import (ADR-186)

Routes under `/api/v1/plugins/imports` (module `plugin-import`). Writes need `PLUGINS_INSTALL`, reads `PLUGINS_USE`; the plan gate (`allowPlugins`) applies to previews and confirm; every row is scoped by the JWT user. Responses are `private, no-store`.

| Route                    | Body                                                                                                 | Answer                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `POST /preview/github`   | `{ source, subdir? }` (`owner/repo[/folder][@ref]` or a github.com / raw.githubusercontent.com link) | `{ kind: 'PLUGIN', draft }` or `{ kind: 'MARKETPLACE', name, candidates[] }` |
| `POST /preview/upload`   | multipart `file` (`.zip` / `.tgz`, 5 MB) + optional `subdir`                                         | same                                                                         |
| `POST /:draftId/confirm` | `{ checksum, acknowledged: true }`                                                                   | `201` the imported plugin                                                    |
| `GET /`, `GET /:id`      |                                                                                                      | the user's imported plugins                                                  |
| `DELETE /:id`            |                                                                                                      | `204`                                                                        |

A `draft` carries `draftId`, `checksum`, `source { kind, ref, commitSha }`, `expiresAt` (30 minutes) and the `preview`: format (`CLAUDE` / `CLAWAI` / `BARE`), name, version, description, author, license, `components[]` (`kind`, `name`, `support` = `USABLE` / `STORED_INERT` / `NOT_SUPPORTED`, `reasonKey`, `url`), `risk`, `warnings[]` (stable keys), file counts. Previews are throttled to 10 a minute.

**Every byte is scanned first (rule 73, ADR-264).** plugin-service carries no scanner: `ImportScanManager` asks file-service's `POST /api/v1/internal/files/scan` (service token, nothing stored) through `clients/file-scan.client.ts` (`FILE_SERVICE_URL`, the shared `.env` value; no new variable). `preview/upload` scans the raw archive after the plan gate and before `readArchive` opens it (ClamAV opens zip and tgz, so the entries are covered; it is scanned under a neutral name picked from the magic bytes, never the user's file name). `preview/github` scans every file the repository returned before `parsePluginBundle` reads it (`plugin-file.txt`, `text/plain`, 4 at once, first bad verdict stops). Empty files are skipped (file-service refuses an empty body; an empty upload is refused by the reader as `UPLOAD_MISSING`), identical bytes are scanned once (CLEAN verdicts remembered by hash for 5 minutes, at most 500), and a refusal outranks an outage. The client calls `fetch` behind the URL guard and logs nothing on success. `confirm` reads only the stored draft, whose bytes were scanned when it was made. Fail closed: only `200 { clean: true }` passes; a refusal is `FILE_SECURITY_CHECK_FAILED` (422), anything else (scanner down, timeout, 401/404/5xx, unreadable body) is `ANTIVIRUS_UNAVAILABLE` (503, retryable); neither carries a host, a signature or the file name, and nothing is extracted, parsed or stored. Both codes are the ones every upload surface answers, so the frontend shows its existing translated texts (`mediaUi.uploadRefusal.rejected`, `files.antivirusUnavailable`).

Limits (`constants/plugin-import.constants.ts`): upload 5 MB; 500 entries; 1 MB an entry; 10 MB unpacked; ratio 100; path depth 12; manifest 256 KB and 16 levels; 100 components a kind; GitHub: 150 files, 5 MB, 10 s a request, 45 s overall, 170 requests; per user 20 plugins, 20 MB, 5 drafts.

Error codes (`PLUGIN_IMPORT_*`, in `errorCode`): `SOURCE_INVALID`, `SOURCE_UNREACHABLE` (502), `SOURCE_NOT_FOUND` (404), `SOURCE_RATE_LIMITED` (**429** with a `Retry-After` header and `retryAfterSeconds` / `retryAt` in the body), `UPLOAD_MISSING`, `UPLOAD_TOO_LARGE` and `FILE_TOO_LARGE` (413; `FILE_TOO_LARGE` is the multer limit, translated by `UploadLimitInterceptor`), `CONTENT_INVALID` (a NUL byte in a stored document) and `PARSE_FAILED` (any other reader or parser crash, so a bad file is a 422 and never a bare 500), `ARCHIVE_UNSUPPORTED`, `ARCHIVE_CORRUPT`, `ARCHIVE_TOO_MANY_ENTRIES`, `ARCHIVE_TOO_LARGE_UNPACKED`, `ARCHIVE_BOMB`, `ARCHIVE_ENCRYPTED`, `PATH_UNSAFE`, `PATH_TOO_DEEP`, `SYMLINK_REJECTED`, `DUPLICATE_ENTRY`, `NON_UTF8`, `MANIFEST_INVALID`, `MANIFEST_TOO_LARGE`, `MANIFEST_TOO_DEEP`, `MANIFEST_FORBIDDEN_KEY`, `NO_PLUGIN_FOUND` (all 422), `DRAFT_NOT_FOUND` / `NOT_FOUND` (404), `CHECKSUM_MISMATCH` / `DUPLICATE_PLUGIN` (409), `QUOTA_PLUGINS` / `QUOTA_BYTES` (403). Added 2026-12-03 (ADR-264), on the two preview routes only: `FILE_SECURITY_CHECK_FAILED` (422, the scan refused the bytes) and `ANTIVIRUS_UNAVAILABLE` (503, the scan could not run).

Import fixes (QA round on v1.215.2): a zip entry that carries a unix symlink mode is refused whatever host the zip names (and a DOS reparse point too), matching tgz; a `SKILL.md` at the root of a folder or repository is lifted to `skills/<name>/SKILL.md` and imported as a one-skill plugin; `stripControlAndInvisible` keeps ZWNJ/ZWJ after an Arabic-, Indic-script or emoji character; GitHub trees (commit SHA + recursive tree) are cached 60 s per `owner/repo@ref` (max 50 entries, in memory); the rate-limit time comes from `Retry-After`, else `x-ratelimit-reset`, else 15 minutes (capped at 1 hour). No GitHub token: plugin settings hold booleans and numbers only (`PluginSettingKey` rules), and a token is a secret, so it waits for a secret store. `PluginImportFilter` adds the `Retry-After` header.

Tables (migration `20261015130000_plugins_import`): `plugin_import_drafts`, `imported_plugins` (unique per `user_id` + `name_key`), `imported_plugin_files` (cascade), `plugin_import_audit`. `user.deleted` removes all four. Supported formats for users: [plugin-import-supported-formats](../02-business-product/plugin-import-supported-formats.md).

## Platform connections, permissions and the platform list (`modules/platform-connections`, 2026-12-23)

The user's connections screen and the admin's platform list. All routes are JWT routes; the owner is always the token's user, and
another user's slug or tool is a plain 404 (no `403`, nothing to tell them apart).

| Route                                           | Permission        | What it does                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /plugins/connections`                      | `PLUGINS_USE`     | Every published, switched-on curated platform: `slug`, `name`, `iconKey`, `category`, `connected`, `needsAdminSetup`, `toolsAfterSignIn`, `installId`, and `tools[]` (`name`, `title`, `risk`, `permission`). `needsAdminSetup` rows are listed to an admin only (or to a user already connected). No credential, token or client secret is ever in a row. |
| `PATCH /plugins/connections/:slug/permissions`  | `PLUGINS_INSTALL` | Body `{ toolName                                                                                                                                                                                                                                                                                                                                           | risk, permission: ASK | ALWAYS | NEVER, confirmDestructive? }`. `ASK`clears the rule.`ALWAYS` on a DESTRUCTIVE tool, or on the whole DESTRUCTIVE class, is refused (`SCOPE_NOT_ALLOWED`): deleting asks every time (`confirmDestructive`is still accepted and ignored). An unknown tool is`TOOL_NOT_FOUND`. Returns the tool list again. |
| `POST /plugins/connections/:slug/refresh-tools` | `PLUGINS_INSTALL` | Reads the platform's tools again with this user's own connection: `STORED`, `NOT_SIGNED_IN` or `UNAVAILABLE`.                                                                                                                                                                                                                                              |
| `DELETE /plugins/connections/:slug`             | `PLUGINS_INSTALL` | Asks the provider to revoke the token (best effort), then deletes the install; the credential, grants, permissions and the user's own tool list cascade. `204`.                                                                                                                                                                                            |

**Read rule.** A tool's READ call on a **connected account** (the platform's auth is not `NONE`) asks once for consent while
`consent.askBeforeRead` is true (default). Then a stored grant, the chat's "allow in this chat" option, or a stored "Always" lets it
through. A public plugin with no account never asks for READ. This is a gate setting, never a stored permission. WRITE asks as before;
DESTRUCTIVE always asks, whatever was stored (a "confirmed" row an older build wrote is ignored); after untrusted content in the
turn, every non-READ call asks again. A tool the user set to `NEVER` is refused before consent (`PLUGIN_TOOL_NEVER_ALLOWED`).

**Outbound-text rule (N3).** In a turn that already holds untrusted content, a READ tool that could carry text to somebody else asks too, **even on a
connected account, with a stored grant, or with `consent.askBeforeRead` off**; only a yes to that very call lets it through. It could carry text when it reaches
outside and takes a URL or free text (`sendsTextOutside`; a schema shape the check does not fully understand, such as an array `type`, `anyOf`/`oneOf`/`allOf`, `$ref`, `additionalProperties` or a field with no `type`, counts as free text: unknown means ask), unless the catalogue says the platform itself is the only recipient
(`platformIsOnlyRecipient`): the platform's seed lists the tools a person read (`readTools`) and, among them, the ones that hand an address or text on
to a third party (`outsideReadTools`: Exa `web_fetch_exa`; Tavily extract, crawl and map). A connected READ tool the seed does not vouch for (another
platform, a user's own server, a tool nobody listed) is **unknown, so it asks**. Decided from the tool's declared arguments and the seed data, never from
tool names in code.

**Risk of a tool.** WRITE unless a person curated it READ (the seed's `readTools`, none yet). A name with delete, remove, purge, drop, destroy,
erase, wipe, truncate, revoke, terminate, uninstall or deactivate is DESTRUCTIVE; a name with transfer, pay, payment, payout, refund, charge, send,
publish, post, invite or share is at least WRITE. A server's `destructiveHint` raises the risk; its `readOnlyHint` is ignored.

**Seeds and the bulk publish.** `modules/admin-curation/constants/platform-seeds/*.seeds.ts` is the data (one file per category, 151 remote
https platforms with the vendor page and the day it was read). `PlatformSeederService` creates each as a disabled draft with the stand-in tool; an
entry an admin touched is never rewritten. A platform is ready when it needs no app, its OAuth app exists in the admin app table, or it supports
discovery with dynamic client registration. `POST /plugins/admin/curated/publish-ready` (`PLUGINS_ADMIN`, body `{ dryRun?, includeSignInOnly?, slugs }`; `slugs` is required and not empty, so the run only touches the platforms an administrator picked) probes at most
`platforms.bulkProbeMaxPerRun` ready drafts, the one tried least recently first (a real run stamps each try on the entry's health, so platforms that keep failing do not take every run; a dry run stamps nothing) (4 at a time, through the guarded client and the host rules) and returns `{ checked, published, signInOnly,
notReady, failed, remaining, rows[] }`; run it again while `remaining` is above 0. A server that lists tools without a sign-in is published with them;
one that answers 401 or 403 is published sign-in-only (its tools are read after the first user signs in, stored in `plugin_install_tools` for that
install only, up to `platforms.userToolsMax`, and a changed or vanished tool loses its stored grants); any other failure leaves the draft.
Before either, a platform that uses discovery must also pass a sign-in check (`canSelfRegister`, or `endpointsFor` with an admin app; it registers
nothing). If its published sign-in data is refused, the draft stays with reason `SIGN_IN_UNAVAILABLE`, in a dry run too.

Settings (admin-editable, seeded): `consent.askBeforeRead` (true), `platforms.bulkProbeMaxPerRun` (25, 1 to 100), `platforms.userToolsMax` (64, 1 to 200).

### Permission rules, names and review fixes (K-FIX, KB, 2026-12-23)

- **Ask beats a class set to Always.** A single tool set to Ask is stored as a tool-level `ASK` row so it wins over the class rule; a class set back to Ask still needs no row. Setting a tool or class to anything but Always also ends the "allow for this chat" grants (`plugin_chat_consents`, `targetKey` = install id) that would still let it run.
- **Withdrawing a stored "always"** (`InstallSecretsRepository.deleteConsent`) deletes the consent row, the tool's `ALWAYS` permission row and the tool's "allow for this chat" grants (`targetKey` = install id) in one transaction. `NEVER` and `ASK` rows stay.
- **A vendor change revokes the grant, not the refusal.** `InstallToolsRepository.replace` deletes the consents, the `ALWAYS` permission rows and the chat grants of tools that changed or went; a `NEVER` or `ASK` row for the same name is kept.
- **`granted_risk` (migration `20261223170000_plugin_tool_permission_granted_risk`).** A tool-level Always remembers the risk the tool had when it was granted. If the tool is re-curated to a higher risk the grant lapses (shown and treated as Ask). A DESTRUCTIVE tool never stands on a stored grant. A legacy row with no `granted_risk` keeps working.
- **Local names (contract 3).** `plugin_install_tools.local_name` is what is stored, shown, offered to the model and used for permissions; the vendor's own name (`name`) goes on the wire (`CatalogTarget.remoteName`, `McpExecutorManager`). A vendor name that is not `[a-z0-9_]{1,40}` (`getJiraIssue`, `notion-search`) is folded, two names that fold to one are `NAME_COLLISION` and only the first is kept. A refresh that leaves nothing usable returns `NO_USABLE_TOOLS` (`InstallToolsOutcomeKind`), after clearing the old list. Publishing a platform whose probed tools are not all plain names publishes it sign-in-only (reason `NAMES_AFTER_SIGN_IN`) so its tools are read with the user's own connection.
- **A public READ can send text out (M4).** In a tainted turn (something a stranger wrote is in the conversation) a no-account READ ask is raised when the tool reaches outside (remote server, `network.publicWeb` or named hosts) and takes a free-text string (`utilities/sends-text-outside.utility.ts`, search depth is an `invariant(security)`). A fixed-choice or fully local tool still never asks. Plugin-service only knows "tainted", so it asks on any tainted turn, not only when injected text is what is being sent.
- **Own MCP server (M5).** A user's own server target is `accountConnected` unless its auth kind is `NONE`, so a READ on it asks like a connected account.
- **OAuth issuer (M6).** `OAuthSignInService` compares the issuer stored with the discovery record with the one on the connect config before the token exchange; a mismatch fails the sign-in. The RFC 9207 `iss` check runs after it.
- **Discovery cache write (L2).** `OAuthDiscoveryRepository.replaceIfUnchanged` updates only where the sealed value is still the one that was read, so two processes cannot overwrite each other. The loser's dynamically registered client stays orphaned at the vendor.
- **Readiness (L3).** A platform the seed says needs an admin app (`platformAppModeOf`: the seed decides, then the manifest) is not self-serve until an admin app exists, even if its manifest says `discovery`.
- **Curated READ tools (M7).** `readTools` in the seeds lists tool names taken from the vendor's own public page (cited in a comment above each list). Only tools that page calls read or read-only are listed (the Exa, Tavily and Notion pages describe reading but never say "read-only"; their seed comments say a person judged them, and `clickup_get_brain_upload`, whose page gives no description, was dropped); `outsideReadTools` names the listed tools that hand an address or text to a third party (see the outbound-text rule); a name with a delete, send, pay or post word still classifies as WRITE or DESTRUCTIVE whatever the list says. GitHub comes from the official repository's tool snapshots (`readOnlyHint: true`); the Atlassian entry also covers Bitbucket, which the same server serves. A platform with no such page stays with no READ tool (Slack, Sentry, Linear, the Google Workspace servers, Canva, Cloudflare, Postman and about 120 more).
- **Names as the server answers them (2026-12-25).** A `readTools` name must match the name in the server's own tool list exactly. AWS Knowledge
  answers every name with an `aws___` prefix; the seed had the bare names, so all five asked. Fixed in the seed. An entry
  already published keeps the risk stored in its manifest until it is published again.

## OAuth sign-in (2026-12-10)

For an installed plugin whose manifest says `OAUTH2_PKCE`, or a user's own server registered with it. The provider must
allow the redirect URI `https://<CLAW_HOSTNAME>/api/v1/plugins/oauth/callback`. Three ways to get a client (2026-12-23,
platform connections): a public PKCE client written in the manifest or by the user (as before); an **admin OAuth app**
(confidential client, below); or **MCP authorization discovery** with dynamic client registration (below). The app wins
over a client id in the manifest; discovery is used only when neither exists.

| Method and path                                 | Permission                   | Response                                                    |
| ----------------------------------------------- | ---------------------------- | ----------------------------------------------------------- |
| `POST /api/v1/plugins/installs/:id/oauth/start` | `PLUGINS_INSTALL`            | `{authorizeUrl, expiresAt}` plus the browser-binding cookie |
| `POST /api/v1/plugins/servers/:id/oauth/start`  | `PLUGINS_MANAGE_OWN_SERVERS` | the same                                                    |
| `GET /api/v1/plugins/oauth/callback`            | none (state and cookie)      | `302` to the frontend                                       |

- **Tools that run other tools.** Atlassian shows only its common tools and runs the rest through `discover` and `executeRead`. `discover` is READ (a search of
  the catalogue). `executeRead` stays WRITE, so it asks: Atlassian's page does not promise that it refuses a change.
- The browser must send the start request with credentials, so the HttpOnly cookie is stored. A callback without it is
  refused: this stops someone linking their own account into another user's plugin with a copied URL.
- A state is single use, lasts 10 minutes, one per target, and only its hash is stored. The PKCE verifier is sealed.
- The callback URL carries the code and the state, so no log keeps it: nginx logs the fixed path (`claw_plugin_oauth`, no query, no referer, its own 429; see [nginx-reference](../08-runtime-devops/nginx-reference.md)) and the service's request log is scrubbed (`scrubRequestLog`).
- Redirects: `/plugins/<slug>?connected=1`, `/plugins/servers?connected=1&server=<id>`, the same pages with
  `connected=0&reason=denied|failed`, and `/plugins?connected=0&reason=expired`.
- Errors on start: `PLUGIN_OAUTH_NOT_SUPPORTED` (the target does not use OAuth), `PLUGIN_OAUTH_NOT_CONFIGURED` (no client
  id), and the usual `404` for another user's id.
- Tokens are sealed in the existing credential tables (refresh token under its own AAD). A token is refreshed 60 s before
  it expires, once at a time across replicas. `invalid_grant` deletes the credential and the user signs in again.
  Disconnect is the existing `DELETE .../credential`.
- Register an own server with `{authKind: "OAUTH2_PKCE", oauth: {authorizeUrl, tokenUrl, clientId, scopes}}` and no
  `credential`. It is stored with no tools, in review. After sign-in the tools are read; the owner then calls
  `approve-changes`.
- A curated entry publishes with OAuth only when its manifest has `auth.oauth.clientId`; the probe then uses
  `probeCredential` as a bearer token. A health check carries no user token, so such an entry can read as down.
  The curated entry view returns `oauth: {authorizeUrl, tokenUrl, scopes, clientId?}` (`null` for other kinds).
  Each scope is 1 to 200 printable ASCII characters without a space, a double quote or a backslash (`OAUTH_SCOPE_PATTERN`).
- The web UI for all of this: [`plugins-installs.md`](../05-frontend/plugins-installs.md#signing-in-with-oauth).

### OAuth apps set by an admin (`modules/oauth-apps`, 2026-12-23)

An admin registers the client the platform gave them, once. One app serves one catalogue slug, or every slug bound to it
(one Google app for Drive, Gmail, Docs, Sheets and Calendar; one Atlassian app for Jira and Confluence). A slug has at
most one app (`plugin_oauth_app_slugs.slug` is the primary key; a second app asking for it is `409
PLUGIN_OAUTH_APP_SLUG_TAKEN`).

| Method and path                                 | Permission      | Notes                                                          |
| ----------------------------------------------- | --------------- | -------------------------------------------------------------- |
| `GET /api/v1/plugins/admin/oauth-apps`          | `PLUGINS_ADMIN` | every app with `hasSecret`, never the secret                   |
| `PUT /api/v1/plugins/admin/oauth-apps/:name`    | `PLUGINS_ADMIN` | create or replace; the body below                              |
| `DELETE /api/v1/plugins/admin/oauth-apps/:name` | `PLUGINS_ADMIN` | `204`; its slugs have no app again (users cannot connect them) |

Body of `PUT`: `clientId`, `clientSecret?` (write-only: leave it out to keep the stored one; `clearSecret: true` removes it),
`tokenAuthMethod` (`CLIENT_SECRET_POST` default, `CLIENT_SECRET_BASIC`, `NONE`), `scopeSeparator` (space or comma),
`extraAuthorizeParams` (at most 10; `access_type=offline` and `prompt=consent` for Google; the names the sign-in owns, such
as `state` or `redirect_uri`, are refused), `usePkce` (default true; switch it off only for a provider that rejects
the parameters), optional `authorizeUrl`, `tokenUrl`, `revocationUrl` (public https, same SSRF syntax checks as everywhere),
`slugs`. Unknown fields are refused. A method that needs a secret with none stored or sent is `422
PLUGIN_OAUTH_APP_SECRET_REQUIRED`.

- The secret is sealed with `PLUGIN_ENCRYPTION_KEY` (AAD `platform` + `oauth-app:<name>`). No response, log line, audit
  row, error or manifest carries it. The audit row (`OAUTH_APP_SAVED`, `OAUTH_APP_DELETED`, target `OAUTH_APP`) holds the
  name, the slugs, the method, `usePkce` and `secretChanged`. A secret that no longer opens (key changed) reads as "no app".
- Exchange and refresh send the secret the way the app says (form field, or `Authorization: Basic` with the id and secret
  form-encoded first); `resource` (RFC 8707) is sent only on a discovered sign-in. `OAuthAppResolverManager.boundSlugs()`
  tells the catalogue which platforms have an app.

### MCP authorization discovery (`modules/oauth`, 2026-12-23)

For a curated entry whose manifest says `auth.oauth.discovery: true` (or has no client id and no app), and for an own server
registered with `oauth: { discover: true, scopes? }`. Bounded and always through `SafeEgressManager`:

1. GET the server address; a `401` with `WWW-Authenticate: Bearer resource_metadata="..."` names the resource metadata
   (accepted only on the server's own origin); otherwise `/.well-known/oauth-protected-resource[/path]`, then the root one.
   The metadata's `resource` must be the server address or a parent path of it. A server with no resource metadata is its
   own authorization server. Its `scopes_supported` (up to 512) are the scopes asked for. When it lists none, the issuer's
   list is used only up to 32 entries; a longer one is the issuer's whole catalogue, so no scope is sent.
2. The authorization server's metadata (`oauth-authorization-server`, then `openid-configuration`). Its `issuer` must be the
   address it was read from, `code_challenge_methods_supported` must list `S256`, and the authorize, token, registration
   and revocation endpoints must be public https addresses on the issuer's own origin.
3. Dynamic client registration (RFC 7591) when `registration_endpoint` exists: a public client when the server allows
   `none`, otherwise `client_secret_post`, otherwise `client_secret_basic`; the answer must include our redirect address
   and, for a secret method, a secret.
4. The result, with the registered client and its secret, is sealed as one blob per server address
   (`plugin_oauth_discoveries`, shared by every user of that address, AAD `platform` + `oauth-discovery:<key>`) for
   `oauth.discoveryCacheHours` (24, 1-168). When the cache lapses the metadata is read again and the registered client
   is kept, so existing refresh tokens stay valid. Two sign-ins starting together register once. A token endpoint
   answering `invalid_client` forgets the registration so the next try registers a new one.
5. `oauth.discoveryTimeoutMs` (8000, 1000-30000) caps each request. A failure is logged as a code only
   (`RESOURCE_MISMATCH`, `ISSUER_MISMATCH`, `ENDPOINT_NOT_ALLOWED`, `NO_PKCE`, ...), never an address or a body, and the
   sign-in answers `PLUGIN_OAUTH_NOT_CONFIGURED`.

### The connect request, the callback and revoking

- `OAuthSignInService.start(owner, { connectRequestId? })` stores the connect request id and the issuer in the state. The
  callback checks `iss` against the stored issuer when the provider sends one (RFC 9207: a different issuer fails the
  sign-in and exchanges nothing). A sign-in started from a connect request ends on
  `/plugins/connected?slug=<slug>&connected=1|0[&reason=denied|failed]`, a page the browser tab can close, and every
  listener registered with `OAuthSignInListenerRegistry` (exported by `OAuthModule`; the connect-request module calls
  `register` when it starts, so the dependency points one way) gets `onSignInFinished` with how it ended. Whoever starts a sign-in
  must set the browser cookie with `applyOAuthCookie(response, result.cookie)`.
- `OAuthTokenManager.revokeAtProvider(owner)` posts the refresh and access tokens to the provider's revocation address
  (RFC 7009, same client authentication) when one is published (the app's, or the discovered one). Best effort: it never
  throws and never blocks; call it before deleting the credential.
- Tokens a provider returns without a refresh token stay usable until they expire; then the user signs in again.

Tables of this part (migration `20261223150000_platform_connections`, additive; the same migration also holds the connect-request
and tool-permission tables of the other platform-connection parts): `plugin_oauth_apps`, `plugin_oauth_app_slugs` (slug is the
primary key, cascade from the app), `plugin_oauth_discoveries`, and two nullable columns on `plugin_oauth_states`
(`connect_request_id`, `issuer`). None of the three new tables holds a user id, so `user.deleted` has nothing to remove there.

### A server that names another origin for sign-in (2026-12-24)

Discovery refuses an authorize or token address that is not on the issuer's own origin, and that stays. Slack's server
names `slack.com`, so it could not be published.

- **Before:** with an admin app, publishing still required the server's addresses to pass discovery.
- **After:** when the admin saved **both** `authorizeUrl` and `tokenUrl` on the app, `canSignIn` accepts them and asks the
  server for nothing. A sign-in already goes to the app's saved addresses (`OAuthTargetManager.addressesFor`). With one
  address or none, discovery and the same-origin rule apply as before.
- **Admin step for Slack:** save `https://slack.com/oauth/v2_user/authorize` and
  `https://slack.com/api/oauth.v2.user.access` on the `slack` app, then publish. Real sign-in not yet tried.
- **Check:** `platform-publish.service.spec.ts` and `oauth-target.manager.spec.ts`.

## The coding agent's tool list (`modules/agent-tools`, 2026-12-23)

`GET /api/v1/plugins/agent-tools` (JWT, `PLUGINS_USE`, `Cache-Control: private, no-store`) lists what the caller's own coding agent (the VS Code extension) may offer its model: the tools of the caller's installed catalog plugins and of the caller's own MCP servers. It is read only. Running a tool stays `POST /plugins/invoke` with its consent flow (`CONSENT_REQUIRED`, then `POST /plugins/consent-requests/:id/decision`, then the same call id again with `consentRequestId`); no platform token, client id or client secret ever leaves the server.

Answer: `{ planAllowed, sources: [{ kind: PLUGIN | SERVER, id, slug, name, state, connected, tools: [{ name, nativeName, title, description, inputSchema, riskLevel, connected }] }], connectPath, serversPath }`.

- `id` is the `installId` (PLUGIN) or `serverId` (SERVER) of the invoke body; `name` is the tool's `toolName`.
- `state`: `READY`; `NOT_CONNECTED` (an install that needs a credential has none, or an own OAuth server is not signed in: the tools are listed with `connected: false`); `DISABLED` (switched off, or own server not approved); `NEEDS_REVIEW`; `UNAVAILABLE` (withdrawn, globally disabled, unreachable or breaker open). `DISABLED`, `NEEDS_REVIEW` and `UNAVAILABLE` list no tools.
- A plan without `allowPlugins` answers `planAllowed: false` and no sources; a failed plan lookup is `503` (fails closed).
- Own servers are listed only while the admin setting `userServers.enabled` is on. Tools are the stored, owner-approved snapshot: nothing here contacts a server.
- Every query is `where { userId }`; another user's rows cannot come back. Text is cleaned again (`cleanModelText`), descriptions are cut at `agentTools.descriptionMaxChars` (300), titles and names at `agentTools.labelMaxChars` (80), at most `agentTools.maxTools` (300) tools in total from at most `agentTools.installsMax` (500) installs and `agentTools.serversMax` (100) servers; names must match `[a-z0-9_]{1,40}` and `plugin_<slug>_<tool>` must fit 64 characters (a model provider's function-name limit, a code invariant).
- `connectPath` and `serversPath` are paths in the web app; the client joins them to the site address it already trusts. The server never names a host.
- Wiring: `AgentToolsModule` is imported by `app/app.module.ts` (the one-line seam the slice report lists; until it is applied the route does not exist and the extension hides the feature).
- Specs: `modules/agent-tools/__tests__/agent-tools.service.spec.ts`.

## Events (2026-12-10)

Published on `claw.events`, best effort (a bus failure never fails the request): `plugin.installed`,
`plugin.uninstalled`, `plugin.invoked` (once per audit row), `plugin.server.registered`, `plugin.server.needs_review`.
Each carries `eventId`, `occurredAt`, ids, names, codes and counts; never arguments, results or credentials. Names:
`EventPattern.PLUGIN_*`; payload types: `packages/shared-types/src/events/plugin-events.types.ts`. audit-service
consumes all five (`PluginAuditConsumer`): one audit row each, `action` = the event name, `entityType` `plugin_install`
or `mcp_server`, severity `MEDIUM` for a call that did not end `OK` and for `needs_review`, otherwise `LOW`.

## Retention (2026-12-10)

`modules/retention` runs 60 s after boot and then every 6 hours. It deletes invocation rows and consent requests older
than `invocations.retentionDays` (default 90), and expired OAuth states, in batches of 1000 (at most 100 batches per
table per run).

## Account deletion

The service subscribes to `user.deleted` (queue prefix `claw.plugins`) and deletes the user's credentials, consents,
installs, invocation audit rows and own MCP servers (their tools and credential go with them) in one transaction, lowering each plugin's `installCount`. It is idempotent and logs
only the event id and counts. If processing throws, the broker retries the durable event.

The same event is delivered again at +1 h and +24 h (`round`); a repeat finds nothing. The invocation audit (can be
large) is deleted first in batches of 1,000 (500 batches at most; more fails the event). An administrator who is deleted
is removed from rows that belong to the platform: `plugin_admin_audit.actor_id` and `plugin_host_rules.created_by` become
`deleted:<random uuid>`, `mcp_servers.decided_by` and `plugin_settings.updated_by` become null. **Not done:** revoking
OAuth tokens at the provider. The service has no revoke adapter (the OAuth modules only exchange and refresh), so the
sealed access and refresh tokens are deleted and not revoked; adding a provider revoke needs the revocation URL in the
catalog or server `oauthConfig`.

## Data and seeding

Tables (migrations `20261013180000_plugins_init` and `20261014090000_plugin_installs`, both additive):
`plugin_catalog_entries`, `plugin_versions`, `plugin_tools`, `plugin_settings`, `plugin_installs` (unique
`(user_id, plugin_id)`), `plugin_tool_consents`, `plugin_credentials` (one per install, ciphertext only) and
`plugin_invocations` (the audit: ids, status, risk, consent decision, a hash of the arguments, sizes and timing, never
the arguments or the result). Batch 3 adds (migration `20261014180000_mcp_servers_and_invoke`, additive and idempotent)
`mcp_servers` (unique `(owner_user_id, url)`, the circuit-breaker columns), `mcp_server_tools` (the approved snapshot, with
`risk_level` default WRITE and `consent_granted`), `mcp_server_credentials` (one per server, ciphertext only), and on
`plugin_invocations` the columns `server_id` and `call_id` (unique with `user_id`) and nullable `install_id` / `plugin_id`.
The in-chat consent card adds (migration `20261015110000_plugins_consent_card`, additive and idempotent) `plugin_consent_requests` (unique `(user_id, call_id)`; redacted preview, argument hash, status, choice, deadline), `plugin_chat_consents` (unique `(user_id, conversation_id, target_key, tool_name)`) and `plugin_tool_consents.confirmed_destructive`. OAuth and retention add (migration
`20261210120000_plugins_oauth_and_retention`, additive) `plugin_oauth_states`, `refresh_ciphertext` / `expires_at` /
`refresh_locked_until` on both credential tables, `mcp_servers.oauth_config` and two indexes for the retention job.

- The three first-party manifests live in `src/modules/seeding/constants/manifests/` (typed TypeScript, validated
  by the schema at seed time) and are upserted on every boot by slug and version. A new entry is created
  `PUBLISHED`; afterwards the seeder adds new versions and updates descriptive fields, and never `status`,
  `globallyEnabled`, `featured` or a tool's `disabledByAdmin`. A published version is immutable: if its manifest
  hash changes without a version bump, the seeder logs it, skips the slug and reports it under
  `versionBumpRequired` (`VERSION_BUMP_REQUIRED`).
- `PluginSetting` defaults are inserted only when the key is missing, so admin edits survive. Keys:
  `userServers.enabled` (true), `userServers.requireApproval` (false), `userServers.allowHttp` (false),
  `loop.maxRounds` (5), `loop.maxCallsPerTurn` (6), `call.timeoutMs` (30000), `call.maxResultBytes` (262144),
  `invocations.retentionDays` (90), `rate.perUserPerMinute` (20), `rate.perUserConcurrent` (3), `oauth.discoveryTimeoutMs` (8000), `oauth.discoveryCacheHours` (24), `agentTools.maxTools` (300), `agentTools.descriptionMaxChars` (300), `agentTools.labelMaxChars` (80), `agentTools.installsMax` (500), `agentTools.serversMax` (100), `connections.waitPollMs` (1000), `connections.catalogCacheMs` (60000), `connections.listMax` (500), `connections.pollFastMs` (2000), `connections.pollSlowMs` (5000), `connections.pollFastWindowMs` (180000), `connections.pollMaxMs` (660000), `connections.lingerMs` (4000), `connections.closeDelayMs` (1500). Each carries bounds in `PLUGIN_SETTING_RULES`; the admin list sends them, so the form keeps no copy.
- The manifest schema is strict and treats the manifest as hostile input; see the service `CLAUDE.md` and
  [skills/add-a-catalog-plugin.md](../../skills/add-a-catalog-plugin.md).
- Deviation from the design: manifests are TypeScript constants rather than `prisma/seeders/catalog/*.json`, so the
  compiled service never depends on a path outside `dist`. The manifest gained `iconKey`, `homepageUrl` and
  `network.publicWeb` (the page reader may reach any public host behind the resolver guard; no other plugin may).

## Upgrading an existing install

A stack installed before the plugin service existed needs these manual steps; nothing creates them for you.

1. **Add the new variables to `.env` by hand.** The installer does not rewrite an existing `.env`. Copy these from `.env.example`:
   `PLUGIN_SERVICE_URL`, `PLUGIN_SERVICE_PORT`, `PLUGIN_DATABASE_URL`, `PG_PLUGIN_USER`, `PG_PLUGIN_PASSWORD`,
   `PG_PLUGIN_DB`, `PG_PLUGIN_PORT`, `PLUGIN_ENCRYPTION_KEY` and (if your `.env` predates it) `RABBITMQ_URL`. Keep the password in `PLUGIN_DATABASE_URL` equal to
   `PG_PLUGIN_PASSWORD`.
2. **Generate `PLUGIN_ENCRYPTION_KEY` yourself.** It must be a random 64-character hex value (32 bytes):
   `openssl rand -hex 32`. Do not keep the all-zero placeholder from `.env.example`: the service refuses to start with it (ADR-172). Do not reuse `ENCRYPTION_KEY`.
   Changing it later orphans stored MCP credentials.
3. **Re-run `scripts/install-tls.sh` (or `install-tls.ps1`)** so the plugin-service certificate gets its SAN
   (`plugin-service`). Without it, HTTPS calls to `https://plugin-service:4021` fail certificate verification.
4. Bring the stack up with `./scripts/claw.sh up`. Runtime `.env` changes need `service:recreate`, not a restart.

## Production

The live server reads `/srv/clawai/.env`, written before this service existed, and the deploy never
starts databases or invents secrets. The service's needs are declared in `scripts/prod-required-env.manifest`
(`PG_PLUGIN_PASSWORD`, `PLUGIN_DATABASE_URL` derived from it, `PLUGIN_ENCRYPTION_KEY` as 64 hex characters,
and the running `claw-pg-plugin` container). Run `scripts/ensure-prod-env.sh --env /srv/clawai/.env --check` first;
without `--check` it appends what is missing and never rewrites a value. Steps and traps:
[add-a-service-to-production](../11-runbooks/add-a-service-to-production.md). The full list of places a service
is wired is [skills/add-a-new-service.md](../../skills/add-a-new-service.md).

## References

- Design: [plugins-and-mcp-design](../implementation/plugins-and-mcp-design.md)
- Decisions: [ADR-171](../13-adr/adr-171-plugins-are-a-separate-service-with-a-curated-catalog.md), [ADR-172](../13-adr/adr-172-plugin-installs-consent-and-credentials.md), [ADR-179](../13-adr/adr-179-user-mcp-servers-are-ssrf-guarded-and-consent-gated.md), [ADR-185](../13-adr/adr-185-the-in-chat-consent-card-parks-the-turn-on-a-stored-argument-bound-request.md)
- Runbook: [runbook-plugin-admin](../11-runbooks/runbook-plugin-admin.md) (ADR-187)
- Runbooks: [add-a-catalog-plugin](../../skills/add-a-catalog-plugin.md), [register-an-mcp-server-safely](../../skills/register-an-mcp-server-safely.md)
- Service rules: [apps/claw-plugin-service/CLAUDE.md](../../apps/claw-plugin-service/CLAUDE.md)

## Tool names are trimmed with a loop (2026-11-29)

`toLocalToolName` (the `plugin_<slug>_<tool>` local name of a server's tool) trims leading and trailing underscores
with a loop instead of `/^_+|_+$/g`, which was quadratic on a long run of underscores (200,000: 16 s). The result is
the same for every input (compared on 20,000 generated names); the name is cut to `LOCAL_TOOL_NAME_MAX` first, so
the loop is a safeguard.

## 6to4 is refused whole (2026-11-30)

A resolved address in `2002::/16` is refused even when the IPv4 address inside it is public, matching the other
outbound guards. Before this only a non-public embedded address was refused.

## The activity feed for the security watchdog (2026-12-06)

`GET /api/v1/internal/plugins/activity-feed` (service token only, never routed by nginx) returns plugin and MCP
activity as metadata for `claw-security-watchdog`: server registrations, invocations and refusals, with the user id
hashed and no arguments or results. The watchdog polls it with a persisted cursor; an unreachable feed makes its MCP
watcher idle with `feed-unreachable`. Code: `src/modules/activity-feed/`. Contract and detectors:
[watchdog MCP feed](../08-runtime-devops/watchdog-mcp-feed.md).

## Platform connections proof kit (2026-12-23)

[ADR-324](../13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md) lets a normal message ask to connect a
platform. Its specs run against a fake sign-in provider and a fake MCP server (`src/modules/__tests__/proof-kit`) that sit behind the
real egress guard through an injected resolver and transport; no production code has a switch for private addresses. Product page:
[platform-connections](../02-business-product/platform-connections.md). Setup of a vendor app:
[runbook-platform-app-setup](../11-runbooks/runbook-platform-app-setup.md).

## Connect requests: the "connect this platform first" card (`modules/connect-requests`, 2026-12-23)

[ADR-324](../13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md). When a normal message (any chat mode) needs a platform the user has not connected, chat-service raises one card here and waits.

- **Table** `plugin_connect_requests` (migration `20261223150000_platform_connections`): `userId`, `slug`, `conversationId`, `messageId`, `surface`, `reason` (a code: `NEEDS_ACCOUNT`, `NEEDS_INSTALL`), `status` (`PENDING`, `CONNECTED`, `DECLINED`, `EXPIRED`), `installId`, `neverSuggest`, `expiresAt`, `decidedAt`, `pendingKey` (unique: one open request per user, platform and conversation; a Compare fan-out shares one card). It holds no message text.
- **Routes for the browser** (JWT, owner always from the token, another user's id is 404, `private, no-store`): `GET /plugins/connect-requests?conversationId=` (the open cards: how a card comes back after a reload, `PLUGINS_USE`), `GET /plugins/connect-requests/timing` (the admin timings the card uses: `pollFastMs`, `pollSlowMs`, `pollFastWindowMs`, `pollMaxMs`, `lingerMs`, `closeDelayMs`; the browser polls nothing until it has them), `GET /plugins/connect-requests/:id`, `POST /plugins/connect-requests/:id/decision {choice: CONNECT | NOT_NOW | NEVER_SUGGEST}` (`PLUGINS_INSTALL`, throttled) answering `{state, nextStep, request, installId?, authorizeUrl?}`. `nextStep` is `CONNECTED`, `SIGN_IN` (open `authorizeUrl`), `ENTER_CREDENTIAL` (a key platform: the user pastes it in the plugin page) or `NEEDS_ADMIN_SETUP` (no OAuth app yet). The sign-in cookie is set on this response.
- **Routes for chat-service** (service token only, `userId` in the body, never routed by nginx): `POST /internal/plugins/platforms/candidates` (the connected platforms first, then the ones the user could connect now; names and one line only; bounded and cached for `connections.catalogCacheMs`, 60 s by default), `POST /internal/plugins/connect-requests` (create or return the open one; 403/404/409 mean "do not ask": plan gate, switch off, platform declined or unavailable), `POST /internal/plugins/connect-requests/:id/wait {userId, waitMs}` (a bounded long poll, at most 20 s a hop, a database read every `connections.waitPollMs`, replica-safe).
- **Rules.** A platform that needs no account is never offered as a card (it is used once installed). One not-connected platform per turn. "Do not suggest again" is kept per platform and user and read by the candidate list. A request is CONNECTED when the install can run tools, read from the install itself, so a sign-in that finishes anywhere settles every open request; the OAuth callback also tells `ConnectSignInListener` (registered with `OAuthSignInListenerRegistry`): CONNECTED settles; DENIED (the provider answered `access_denied`: the user said no) closes the request as DECLINED ("Not now", the platform is not offered again in that chat); FAILED (anything technical) closes it as EXPIRED, so the platform can be offered again. A pending request past `expiresAt` reads EXPIRED.
- **Admin settings** (seeded, audited): `connections.autoSuggest` (true, the master switch), `connections.requestTtlMinutes` (10), `connections.maxPlatformsPerTurn` (3), `connections.maxCandidates` (80, hard cap 200), `connections.waitPollMs` (1000), `connections.catalogCacheMs` (60000) and the card timings `connections.pollFastMs` (2000), `connections.pollSlowMs` (5000), `connections.pollFastWindowMs` (180000), `connections.pollMaxMs` (660000), `connections.lingerMs` (4000), `connections.closeDelayMs` (1500); `connections.listMax` (500) caps the connections screen list.
- **Retention and deletion.** The retention sweep deletes closed requests past the retention window but keeps `neverSuggest` rows; `user.deleted` deletes all of the user's rows.
- Code of this part: `modules/connect-requests` (service, flow and candidate managers, repositories, `ConnectSignInPort` with `OAuthConnectSignInAdapter`). Specs sit beside it.

## The run ledger: one change per user request (2026-12-23, K-FIX worker KA, B1)

- **Why:** four Compare lanes, a fallback model, an escalation tier, a lab step or a redelivered event each ran the same
  tool call and, with an "Always" grant, wrote the same thing four times. The model words each call differently, so a hash
  of the arguments cannot match them. The ledger keys on the request instead.
- **Table:** `plugin_run_claims` (`PluginRunClaim`, migration `20261223160000_run_ledger`). One row per (user, run id,
  target, tool, ordinal). The first loop to claim a (run, target, tool) is its owner (`ownerKey`, a unique hash set only on
  the electing row). The owner may make its next deliberate call (the next ordinal); every other loop only gets the owner's
  first stored outcome. The row holds **no arguments**; the result excerpt is fenced and capped (`runLedger.replayMaxBytes`)
  and not kept at all for a zero-retention turn.
- **Where:** `modules/run-ledger` (`RunLedgerManager.claim/peek/finish/release`), called from `PluginInvokeService.guarded`
  after the breaker check and before the quota reserve. READ tools and calls with no `run` (the coding agent, the user
  route) are untouched.
- **Wire:** the internal invoke body takes an optional strict `run {id, owner, ordinal}` and `zeroRetention`. chat-service
  sends the same `run.id` for every lane, tier, fallback and lab step of one user message; the owner is one id per loop.
- **Outcomes:** a second call gets the first call's stored result with `PLUGIN_RUN_REPLAYED`; while the first is still
  running it waits up to `runLedger.waitSeconds` and then says `PLUGIN_RUN_IN_PROGRESS`; a call that left but has no known
  end (timeout, aborted, adapter failure, a crashed claim past `runLedger.staleClaimSeconds`) is stored unknown and never
  repeated (`PLUGIN_RUN_OUTCOME_UNKNOWN`); an unreadable ledger refuses the write (`PLUGIN_RUN_LEDGER_UNAVAILABLE`). A call
  that never left (quota refused, no credential, adapter missing, blocked, a refused address, a failed lookup, a refused
  connection, an open breaker) frees its claim.
- **Unknown effect (N4):** a NON-READ call whose effect is not known (our own timeout, a connection cut after the request was sent, an
  oversized answer, a crash inside the adapter) is answered with `errorCode: PLUGIN_RUN_OUTCOME_UNKNOWN` (the status keeps its
  `TIMEOUT` or `ERROR`), its claim is stored unknown, and the text says it may have happened. The executor says which it is: `effect`
  `NOT_SENT` (surely before the request left: the transport knows the TLS connection was not up) or `UNKNOWN` (the connection was up); an HTTP 4xx
  answer is the platform's own refusal and a known failure. READ calls keep their codes (`TIMED_OUT`, `RESULT_TOO_LARGE`, `TOOL_FAILED`).
  chat-service also treats a plugin-service answer with no status and no `errorCode` that is not a 4xx (a 5xx, an unreadable 2xx) as
  unknown for a change (`PLUGIN_SERVICE_ERROR`): the service can fail after the send. Only a 4xx with no code (`PLUGIN_SERVICE_REFUSED`) proves it never left.
- **Expiry (N2):** an expired claim is cleared by `deleteExpiredRunTool(key, now)`, which removes only rows expired at that caller's own `now`; two
  callers that both saw the old owner expired end with one winner (the loser's insert meets the unique `owner_key` and it re-reads the winner). The
  owner row is lengthened whenever its loop makes a further call (`extendOwner`), so a run longer than the retention cannot be elected again, and
  live rows left behind an expired owner are answered, never overwritten. Proved on a real Postgres 18 with two sessions (60 rounds x 6
  sessions: always one winner; the old statement gave two).
- **No card for a replay:** a lane that would only replay an already-made change does not raise a consent card (`peek`).
- **Settings (admin, plugin scope):** `runLedger.retentionMinutes` (default 30, 19-1440), `runLedger.waitSeconds` (45, 1-120),
  `runLedger.staleClaimSeconds` (120, 30-900), `runLedger.replayMaxBytes` (4000, 0-65536). Rows expire by timer and lazily;
  account deletion removes them. The retention minimum (19) is derived in `run-ledger/utilities/retention-floor.utility.ts`, not typed: the largest
  stale time (900 s) + one consent card lifetime (120 s) + the longest tool call (60 s) + its grace (1 s), rounded up to the next minute, so a claim
  never expires while its request is still running or waiting on a card.
- **Zero retention (M8):** the invoke body and the consent wait carry `zeroRetention`; a zero-retention call stores **no** `argsPreview` when its
  consent request is opened (the card gets the preview in the answer to that call only, so a client without cards, a Stop or a crash leaves nothing
  in the database; a card reloaded later shows an empty preview); the wait route still blanks a settled or lapsed request; the ledger keeps no
  result text.
- **Honest limits:** with the "Ask" setting up to four lanes may each raise a card, and each approval writes once in total;
  a lab that shares one run id across steps replays a second deliberate write of the same tool by a different step; a
  Regenerate of the same lab user message replays within the retention time.
