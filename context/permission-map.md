# Permission Map

**38 permissions** gate every feature. Source of truth: the `Permission` enum in
`packages/shared-types` (`.ai/manifests/permissions.json`). Enforced by
`@claw/shared-auth` (`AuthGuard` + `RolesGuard` + `RequirePermissions`) on
services, and by the `useFeatureGates` hook on the frontend.

## Roles

RBAC roles: **ADMIN, OPERATOR, VIEWER, USER**. Permissions are granted per role;
admins manage grants via `PUT /api/v1/admin/roles/:id/permissions`.
A seed default a system role was already offered is never added again, and giving or
taking `ADMIN_*` / `PLUGINS_ADMIN` needs the super administrator
([ADR-240](../docs/13-adr/adr-240-a-role-change-is-one-locked-write-that-ends-the-sessions.md)).

## The 38 permissions (from the manifest)

**Chat / models**
`CHAT_USE`, `CHAT_READ_OWN`, `CHAT_DELETE_OWN`, `COMPARE_USE`, `JUDGE_USE`,
`ROUTER_USE`, `MODEL_USE_ALLOWED`, `MODELS_CATALOG_VIEW`

**Memory / context**
`MEMORY_USE`, `MEMORY_CREATE_OWN`, `MEMORY_READ_OWN`, `MEMORY_UPDATE_OWN`,
`MEMORY_DELETE_OWN`, `CONTEXT_PACK_CREATE_OWN`, `CONTEXT_PACK_READ_OWN`,
`CONTEXT_PACK_UPDATE_OWN`, `CONTEXT_PACK_DELETE_OWN`

**Files / research / agent**
`FILES_USE`, `RESEARCH_USE`, `AGENT_USE`

**Workspace**
`WORKSPACE_VIEW`, `WORKSPACE_APP_CONFIG_VIEW`, `WORKSPACE_CONNECT_OWN`,
`WORKSPACE_READ_OWN`, `WORKSPACE_SYNC_OWN`, `WORKSPACE_ACTION_OWN`

**Dashboard**
`VIEW_DASHBOARD`

**Admin (management)**
`ADMIN_USERS_MANAGE`, `ADMIN_PLANS_MANAGE`, `ADMIN_PERMISSIONS_MANAGE`,
`ADMIN_CONNECTORS_MANAGE`, `ADMIN_MODELS_MANAGE`, `ADMIN_ROUTING_MANAGE`,
`ADMIN_WORKSPACE_AUTOMATION_MANAGE`, `ADMIN_WORKSPACES_VIEW`, `ADMIN_USAGE_VIEW`,
`ADMIN_LOGS_VIEW`, `ADMIN_SYSTEM_VIEW`, `ADMIN_SETTINGS_MANAGE` (writes to the admin-tunable settings registry, rule 76; ADMIN-only)

**Live Intelligence (ADR-221)**
`LIVE_USE` (granted to every signed-in USER by default). live-service enforces it since
2026-11-30 with the one feature-access rule (platform switch, and for a non-admin both
`LIVE_USE` and the plan state `ENABLED`) on resolve, create, approve credits, mode or
language change, enhance, and for a running session (heartbeat, audio; last good answer
for at most 5 minutes of an auth outage). History, export, delete and close need no
permission (owner-scoped). Every route and its gate:
`apps/claw-live-service/src/modules/access/__tests__/route-gates.spec.ts`. The plan's free
monthly seconds and the PAYG meter on `PaygSurface.LIVE_INTELLIGENCE` do the per-tier
usage limiting, `ADMIN_LIVE_MANAGE` (ADMIN-only: sources, capacity, policy, global
provider budget, per-user usage). Both are seeded in `seed.cjs` and `seed-permissions.cjs`.

**Highlight Studio (2026-11-29)**
`HIGHLIGHTS_USE` (granted to every USER by default; since ADR-240 an admin removal
stays). Since 2026-11-30 live-service applies the one feature-access rule to **new work
only** (`featureEnabled` and no `killSwitch`; for a non-admin both `HIGHLIGHTS_USE` and
the plan state `ENABLED`); the retired policy flag `plans[slug].enabled` can only refuse
creating a job. Owner reads, stream, downloads, deletes, cancels and channel
disconnects need no permission. `GET /highlights/plans` is public (no sign-in, throttled,
limits only, ADR-256) and works with the feature off. `ADMIN_HIGHLIGHTS_MANAGE` (ADMIN-only: the Highlight
policy, every job, the YouTube OAuth app). Both are in `seed.cjs`,
`seed-permissions.cjs` and `rbac.constants.ts`. A role's permission list is capped
at the catalogue size (`ROLE_PERMISSIONS_MAX`, auth-service), not a fixed number.

`ADMIN_PLANS_MANAGE` is the server-side gate for plan CRUD, immutable price
versions, subscriber counts, provider-cost and margin dashboards, refunds, and
manual reconciliation. Hiding the `/admin/billing` or plan-price navigation is
only a usability measure; each auth-service and payment-service endpoint must
enforce the permission independently.

## USER default grants

Seeded from `USER_DEFAULT_PERMISSIONS` in
`apps/claw-auth-service/src/common/constants/rbac.constants.ts`: `CHAT_USE`,
`CHAT_READ_OWN`, `CHAT_DELETE_OWN`, `WORKSPACE_VIEW`, `WORKSPACE_APP_CONFIG_VIEW`,
`WORKSPACE_CONNECT_OWN`, `WORKSPACE_READ_OWN`, `WORKSPACE_SYNC_OWN`,
`WORKSPACE_ACTION_OWN`, `MODEL_USE_ALLOWED`, `AGENT_USE`, `RESEARCH_USE`,
`LIVE_USE` (ADR-221), `HIGHLIGHTS_USE` (2026-11-29), `FILES_USE`, among others. The constant is the full list.
Everything else (memory/context management pages, observability, admin) is
withheld by default and admin-grantable per role.

## `_OWN` vs `ADMIN_*` vs `_VIEW`

- **`*_OWN`** — the user acts on their own records only (service validates
  ownership).
- **`ADMIN_*_MANAGE`** — full mutate/delete across all users; ADMIN-gated.
- **`*_VIEW` (narrow read)** — e.g. `WORKSPACE_VIEW` + `WORKSPACE_APP_CONFIG_VIEW`
  let USER browse the workspace shell and admin-created provider-app-configs
  (sanitised, no secrets) but not mutate them — write/delete stays behind
  `ADMIN_WORKSPACE_AUTOMATION_MANAGE`.

## Plan entitlement gates (separate from permissions)

Distinct from RBAC permissions: `@claw/shared-entitlements` `Plan.allow*` flags —
`allowCompareMode`, `allowJudgeMode`, `allowCriticReview`, `allowResearchMode`,
`allowWorkspaces`, `allowMemory`, `allowContextPacks`. A feature can require BOTH
a permission (role can do it) AND an entitlement (plan allows it). Critic always
requires Judge (`allowCriticReview` ⇒ `allowJudgeMode`, DTO-enforced).

## How to add a permission

1. Add to the `Permission` enum in `packages/shared-types`.
2. Seed the grant in auth-service RBAC constants (which roles get it by default).
3. Guard the endpoint with `RequirePermissions(...)`.
4. Gate the FE via `useFeatureGates` / permission checks; add i18n for any new
   UI. This is the authentication-security pack in
   [task-router.md](task-router.md).

## PAYG connector credit

| Permission             | Who                                  | Gates                                                                                             |
| ---------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `BILLING_CREDIT_TOPUP` | user (in `USER_DEFAULT_PERMISSIONS`) | Viewing credit packages and starting a top-up checkout. Buying credit is a normal account action. |
| `ADMIN_CREDIT_MANAGE`  | operator                             | Granting/adjusting a wallet and editing the package catalog.                                      |

Deliberately **separate from `ADMIN_PLANS_MANAGE`**: both touch money, but a
plan editor must not be able to mint balance into a user's wallet. Splitting
them is what keeps "who can change a price" and "who can create money" as two
different answers.

## Per-user admin panels: the page permission is not the endpoint permission

The admin users page is gated on `ADMIN_USERS_MANAGE`, but the two per-row
statistics panels it opens are **not**:

| Endpoint                                               | Service | Permission           |
| ------------------------------------------------------ | ------- | -------------------- |
| `GET /api/v1/admin/users/:userId/usage-statistics`     | auth    | `ADMIN_USAGE_VIEW`   |
| `GET /api/v1/admin/users/:userId/usage-breakdown`      | auth    | `ADMIN_USAGE_VIEW`   |
| `GET /api/v1/admin/usage-analytics`                    | auth    | `ADMIN_USAGE_VIEW`   |
| `GET /api/v1/files/admin/transcription-costs`          | file    | `ADMIN_USAGE_VIEW`   |
| `GET /api/v1/admin/users/:userId/plan-overview`        | auth    | `ADMIN_PLANS_MANAGE` |
| `GET /api/v1/admin/billing/users/:userId/subscription` | payment | `ADMIN_PLANS_MANAGE` |

Reading what an account consumed and managing accounts are different powers, so
they stay different permissions. Two consequences that are easy to get wrong:

1. **Each button must be gated on the permission its own endpoint enforces**,
   never on the page's. Gating on `ADMIN_USERS_MANAGE` hands a user-manager
   without usage access a control that 403s on every click — the same mistake
   the model-costs page made against `ADMIN_ROUTING_MANAGE`.
2. **The two halves of the subscription panel must agree.** `plan-overview`
   overrides its controller default to `ADMIN_PLANS_MANAGE` precisely so it
   matches the payment-service half; if they disagreed, the modal would
   half-load for anyone holding only one of the two.

## Coding-agent organizations: membership, not a permission

`agent/organizations/*` in agent-service is gated by **organization membership
and organization role** (`OWNER`/`ADMIN`/`MEMBER`), not by a catalog
permission. `OrganizationAccessService` checks it in the service layer
(REQ-SEC-001, fixed 2026-09-26 in `cbe566511`).

| Action                                         | Who                          |
| ---------------------------------------------- | ---------------------------- |
| Create an organization                         | any signed-in user (→ OWNER) |
| List members, read the org's own policy        | member                       |
| Add member, update policy, set SSO metadata    | OWNER or ADMIN               |
| Read the device matrix                         | OWNER or ADMIN               |
| Grant the OWNER role                           | OWNER only                   |
| Anything, as a non-member (platform ADMIN too) | 404                          |

Platform RBAC roles grant **no** cross-organization access. A future
remove/demote endpoint must refuse removing the last OWNER.

## Agent device tokens: `device` vs `mobile` class (F097, ADR-144)

A paired agent device holds a bearer signed by agent-service, not a user JWT, and
it is verified only by `DeviceAccessGuard` on routes marked `@Public()`. The
credential has a **class** (`devices.tokenClass`, `DeviceTokenClass` in
`@claw/shared-types`), fixed at pairing.

| Class    | Scopes                                              | Reaches                                                                                       | Access TTL / refresh / re-pair |
| -------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------ |
| `device` | the desktop `DeviceScope` set (shell, fs, schedule) | the existing desktop routes (`sessions/attach`, `commands/pending`, chunks, CLI capabilities) | config (900 s / 30 d)          |
| `mobile` | `runs:read`, `runs:approve`, `runs:cancel` only     | the ten `agent/mobile/*` routes and nothing else                                              | 600 s / 7 d / 30 d absolute    |

| Mobile route                                                                                             | Scope          |
| -------------------------------------------------------------------------------------------------------- | -------------- |
| `GET agent/mobile/commands`, `.../commands/:id`, `GET agent/mobile/capabilities`, `.../capabilities/:id` | `runs:read`    |
| `POST .../commands/:id/approve`, `.../reject`, `POST .../capabilities/:id/approve`, `.../reject`         | `runs:approve` |
| `POST .../commands/:id/cancel`, `POST .../capabilities/:id/cancel`                                       | `runs:cancel`  |

Both classes are signed with their own key derived from `JWT_SECRET`, so no other service accepts them. A banned,
suspended, deactivated or deleted account loses every device, session key and runner token
([ADR-269](../docs/13-adr/adr-269-agent-credentials-stay-in-agent-service-and-end-with-the-account.md)).

Rules that hold the line (all in agent-service, all tested):

1. **Default deny.** `@MobileRoute()` is the only thing that makes a route reachable by a phone, and it also makes
   the route unreachable by a desktop device token. `DeviceAccessGuard` answers 403 either way, and closes a
   mobile route that names no scope. The route inventory test enumerates every controller and proves it.
2. **A mobile token is not a user token.** It is signed with a key derived from `JWT_SECRET` and its own audience,
   so the global `AuthGuard` and the signature-only guards of other services cannot read it. A phone can never
   call the web user routes (devices, runners, policies, schedules, capability propose or rollback).
3. **Scopes are the intersection** of the token, the live device row and the fixed mobile list. Narrowing the
   row takes effect on the next call; nothing can widen past the list (`PATCH agent/devices/:id` refuses it).
4. **Owner only.** Every call runs as `device.userId`; someone else's command is a 404.
5. **Issued by the owner.** Only a user JWT on `pair/approve` can mint a mobile device (max 5 live per user), and
   only the owner (user JWT) can revoke it. A mobile token cannot pair, approve a pairing, or revoke a device.

Plugins and MCP use `PLUGINS_USE` (browse and call), `PLUGINS_INSTALL` (install and configure) and
`PLUGINS_MANAGE_OWN_SERVERS` (own MCP servers); all three are USER defaults, and the plan gate `allowPlugins` is on for
every plan. `PLUGINS_ADMIN` (catalog, approvals, host rules, settings, audit) is ADMIN only. Frontend: `/plugins`
needs `PLUGINS_USE` plus `allowPlugins`; `/admin/plugins` needs `PLUGINS_ADMIN`.

New Thread generation requires `THREAD_GENERATION_USE`, the plan's `THREAD_GENERATION` feature state `ENABLED`
(ADR-242; administrators always pass), and room in the plan's Thread allowance (per month and lifetime). Live
(`LIVE_USE`) and Highlight Studio (`HIGHLIGHTS_USE`) follow the same rule, `resolveFeatureAccess`. Publication read/create/update/publish are
user permissions; report moderation requires `THREAD_PUBLICATIONS_MODERATE`.
Authenticated public contributions do not require generation entitlement.

## Admin-tunable settings (rule 76)

| Endpoint                                          | Service | Permission              |
| ------------------------------------------------- | ------- | ----------------------- |
| `GET /api/v1/admin/tunable-settings`              | auth    | `ADMIN_SYSTEM_VIEW`     |
| `GET /api/v1/admin/tunable-settings/:key/history` | auth    | `ADMIN_SYSTEM_VIEW`     |
| `PUT /api/v1/admin/tunable-settings/:key`         | auth    | `ADMIN_SETTINGS_MANAGE` |
| `DELETE /api/v1/admin/tunable-settings/:key`      | auth    | `ADMIN_SETTINGS_MANAGE` |

The other services that host settings use the same two permissions under their own prefix. New on 2026-12-22:
`/api/v1/live/admin/tunable-settings` (platform media), `/api/v1/workspace/admin/tunable-settings` (delivery) and
`/api/v1/file-generations/admin/tunable-settings` (file rendering).

## Incident service (ADR-229, 2026-12-23)

| Endpoint                                                           | Gate                                                                                                                           |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /incidents/challenge`, `POST /incidents/keys`, rotate, revoke | Signed-in user; the account budget; `key_registration` switch                                                                  |
| `POST /incidents/events`                                           | User token plus an Ed25519 signature per batch; `ingest` and `uploads` switches and enrolment (same 403)                       |
| `GET /incidents/mine`, `DELETE /incidents/mine`                    | The signed-in user, own rows only                                                                                              |
| `/incidents/admin/*`                                               | `ADMIN` role plus `ADMIN_SYSTEM_VIEW`; changes also `ADMIN_SETTINGS_MANAGE`. A refused call writes `ADMIN_DENIED` to the audit |
| `/incidents/admin/tunable-settings`                                | The same two settings permissions (scope `incident`)                                                                           |

## Files from chat (2026-12-22)

| Action                                  | Gate                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------------------- |
| Convert, edit, pack or hand back a file | `FILES_USE`, read by file-service before any byte; unreadable permissions refuse          |
| Find or delete own files                | Signed-in owner; every id is checked; a foreign id is 404                                 |
| Answer the delete card                  | Owner of the message                                                                      |
| Send a file (`/workspace/deliveries`)   | Signed-in owner; only to their own email or their own writable Drive connection (ADR-321) |

## Video projects, media settings and vendor tools (2026-12-24)

Voice, pictures, single clips, music and (since 2026-12-24) multi-scene videos are live; admins can switch each off (see the [spec](../docs/02-business-product/video-voice-and-vendor-tools-spec.md)).

| Endpoint                                                                                                                                    | Service   | Gate                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/video-projects`, `GET :id`, `POST :id/start`, `stop`, `retry`, `shots/:shotId/retry`, `GET :id/captions`                       | image     | Signed-in owner; another user's project is 404; `media.video.projectsEnabled` off answers `VIDEO_PROJECTS_OFF` |
| `GET /api/v1/internal/video-projects/director-limits`, `by-key`, `POST` (create), `POST preflight`, `GET :id`, `POST :id/assistant-message` | image     | Service token only; the path stays closed at the public edge                                                   |
| `POST /api/v1/internal/content-check`                                                                                                       | image     | Service token only; the path stays closed at the public edge                                                   |
| `POST /api/v1/internal/files/compose`, `/compose/stop`, `GET /compose/capabilities`                                                         | file      | Service token only; `file.compose.enabled` off refuses                                                         |
| `POST /api/v1/internal/credit/media-quote`, `POST /api/v1/internal/credit/job-refund`                                                       | auth      | Service token only                                                                                             |
| `POST /api/v1/internal/credit/platform-cost`, `POST /api/v1/internal/credit/may-start`                                                      | auth      | Service token only; the path stays closed at the public edge                                                   |
| `GET /api/v1/admin/credit/late-settles`                                                                                                     | auth      | `ADMIN` role plus `ADMIN_CREDIT_MANAGE`                                                                        |
| `/api/v1/admin/media/tunable-settings` (read, history, write, reset)                                                                        | image     | Read `ADMIN_SYSTEM_VIEW`, write `ADMIN_SETTINGS_MANAGE` (the same two as above, scope `media`)                 |
| `GET /connectors/models-by-kind`                                                                                                            | connector | Same permission as `available-models` (code comment)                                                           |

Plan gate: the plan feature `allowImageGeneration` is checked **only in chat-service** before a video is dispatched. The image-service
project routes have no plan check of their own, and the Free plan rule (one 15-second drawn video a month) is the plan slug `free`
plus the `media.video.free*` settings. Vendor web search and code runs are not a permission; they are the `chat.vendor*` settings
and a priced model (the Free plan is off by default).

## Who may change settings

`ADMIN_SETTINGS_MANAGE` is ADMIN-only (in the admin catalogue, in no default user grant). A key may name a stricter `editPermission`.

Review when: a permission or a role grant changes.
