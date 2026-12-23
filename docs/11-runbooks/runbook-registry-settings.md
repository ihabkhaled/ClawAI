# Runbook — admin-tunable settings (registry)

Rule: [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md) ·
Decisions: [ADR-295](../13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md),
[ADR-296](../13-adr/adr-296-the-free-turn-ceiling-is-one-auth-owned-setting.md),
[ADR-297](../13-adr/adr-297-payment-service-hosts-its-own-settings-registry.md),
[ADR-298](../13-adr/adr-298-chat-and-routing-settings-registries.md),
[ADR-301](../13-adr/adr-301-second-money-panel-and-first-adopters-of-the-shared-registry-module.md) ·
Screen: [admin registry settings](../05-frontend/admin-registry-settings.md)

These services host a registry: **auth**, **payment**, **routing**, **chat**, and (on the shared `@claw/shared-settings-nest` module,
[ADR-300](../13-adr/adr-300-shared-tunable-settings-nest-module.md), first keys in [ADR-301](../13-adr/adr-301-second-money-panel-and-first-adopters-of-the-shared-registry-module.md))
**threads**, **thread-generation**, **file**, **research**, **file-generation**, **workspace** and **live**. Each has its own `tunable_settings` and `tunable_setting_history` tables and the page
`/admin/settings/<scope>`. live-service had none until the file studio (2026-12-22) gave it the limits for platform links.

| Service           | Scope               | Route prefix (under `/api/v1`)             | Metric prefix of the settings series |
| ----------------- | ------------------- | ------------------------------------------ | ------------------------------------ |
| auth              | `auth`              | `admin/tunable-settings`                   | `claw_auth_settings_*`               |
| payment           | `payment`           | `admin/billing/tunable-settings`           | `claw_payment_settings_*`            |
| routing           | `routing`           | `routing/tunable-settings`                 | `claw_routing_settings_*`            |
| chat              | `chat`              | `admin/chat/tunable-settings`              | `claw_chat_settings_*`               |
| threads           | `threads`           | `admin/threads/tunable-settings`           | `claw_threads_settings_*`            |
| thread-generation | `thread-generation` | `admin/thread-generation/tunable-settings` | `claw_threadgen_settings_*`          |
| file              | `file`              | `files/admin/tunable-settings`             | `claw_file_settings_*`               |
| research          | `research`          | `admin/research/tunable-settings`          | `claw_research_settings_*`           |
| file-generation   | `filegen`           | `file-generations/admin/tunable-settings`  | `claw_filegen_settings_*`            |
| workspace         | `delivery`          | `workspace/admin/tunable-settings`         | `claw_workspace_settings_*`          |
| live              | `platform-media`    | `live/admin/tunable-settings`              | `claw_live_settings_*`               |

**The convert worker has no database, so it has no registry.** Its limits (`convert.*`, `office-edit.*`) and those of the output
check (`output.verify.*`) are on the **file** page: file-service hosts them and sends the values with each job
([runbook](runbook-convert-worker.md#limits)).

`admin/threads`, `admin/thread-generation` and `admin/research` need their own nginx location to the service (added in `infra/nginx/locations.conf`), because the generic `/api/v1/admin`
prefix goes to auth-service. `files/admin`, `file-generations/admin`, `workspace/admin` and `live/admin` are already covered by the
location of their service.

## Change a number

1. Open `/admin/settings/<scope>` as an administrator (read needs `ADMIN_SYSTEM_VIEW`, write needs `ADMIN_SETTINGS_MANAGE`).
2. **Edit**, type the value inside the shown bounds, write the reason, confirm. A **Dangerous** key asks a second time.
3. It is live on the replica that took it at once and on the others within about 60 s. A key marked "Applies to the next run" waits for the
   next run of its job.
4. The history sheet shows who changed what, when and why. The server also logs `settings.changed` (ids and keys only).

## Undo

- **Reset** on the row deletes the stored value, so the default applies again. The next change starts from a higher version, never an old one.
- A stale page (someone else changed it) answers 409: press Reload and try again.
- **Rollback of a deploy:** an older image ignores the two tables; nothing to undo in the database.
- **A tighten-only or raise-only key** (`routing.syncedPriceMaxChangeFactor`, `threads.formatAttemptsPerDay`, `file.chunkedUploadMaxOpenSessionsPerUser`,
  `research.sourceRetentionDays`) resets to its default, which is the old constant: the loosest value for the first three, the minimum (30 days) for
  retention. A reset therefore never gives a looser or shorter-lived result than before the setting existed, and needs the same reason and audit.

## When the registry cannot be read

- A key with failMode **Default** serves its default (or the last valid value it cached); a key with **Refuse** refuses the request it guards.
- Alerts: `ClawAuthSettings*`, `ClawPaymentSettings*`, `ClawRoutingSettings*`, `ClawChatSettings*` plus `ClawThreadsSettings*`, `ClawThreadGenSettings*`, `ClawFileSettings*`, `ClawResearchSettings*`, `ClawLiveSettings*`, `ClawWorkspaceSettings*`, `ClawFileGenSettings*` (rules in `infra/prometheus/rules/<service>-settings.rules.yml`) and the two cap alerts `ClawThreadGenClaimsDeferredSustained` and `ClawFileChunkedUploadSessionCapHit` (invalid value, load failures, stale
  cache, unexpected change burst, replicas on different versions). Series are `claw_<service>_settings_*`; a value never appears in a label.
- Check the database: the two tables exist and `tunable_settings` has one row per key (the boot seeder adds missing keys and never overwrites).

## New service adoption (developers)

A service with no registry registers the shared Nest module instead of copying one: [ADR-300](../13-adr/adr-300-shared-tunable-settings-nest-module.md)
holds the recipe (registry file, one wrapper module with `TunableSettingsModule.register`, a required actor resolver, two Prisma models and an
`IF NOT EXISTS` migration, the package and Dockerfile lines, a metrics class, scrape job and rules, the nginx location and the frontend scope entry).
Check after the first deploy: the two tables exist, `tunable_settings` has one row per key, `GET /api/v1/metrics` shows `claw_<service>_settings_loaded_rows`, and
`/admin/settings/<scope>` lists the keys. Rollback is reverting the service's adoption commit; the tables are unchanged.

## Add a number (developers)

[skills/convert-a-constant-to-a-setting.md](../../skills/convert-a-constant-to-a-setting.md): one line in the service's `*.settings.ts`, a
reader at the moment of use, the old constant deleted, a spec, and the translated title and description in
`apps/claw-frontend/src/lib/i18n/locales/registry-setting-text/<scope>.ts` (a guard test fails without them). A money number needs the written
trade-off note and a three-lens panel first.
