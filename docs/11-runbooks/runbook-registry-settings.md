# Runbook — admin-tunable settings (registry)

Rule: [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md) ·
Decisions: [ADR-295](../13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md),
[ADR-296](../13-adr/adr-296-the-free-turn-ceiling-is-one-auth-owned-setting.md),
[ADR-297](../13-adr/adr-297-payment-service-hosts-its-own-settings-registry.md),
[ADR-298](../13-adr/adr-298-chat-and-routing-settings-registries.md) ·
Screen: [admin registry settings](../05-frontend/admin-registry-settings.md)

Four services host a registry: **auth**, **payment**, **routing**, **chat**. Each has its own `tunable_settings` and
`tunable_setting_history` tables and the page `/admin/settings/<scope>`.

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

## When the registry cannot be read

- A key with failMode **Default** serves its default (or the last valid value it cached); a key with **Refuse** refuses the request it guards.
- Alerts: `ClawAuthSettings*`, `ClawPaymentSettings*`, `ClawRoutingSettings*`, `ClawChatSettings*` (invalid value, load failures, stale
  cache, unexpected change burst, replicas on different versions). Series are `claw_<service>_settings_*`; a value never appears in a label.
- Check the database: the two tables exist and `tunable_settings` has one row per key (the boot seeder adds missing keys and never overwrites).

## Add a number (developers)

[skills/convert-a-constant-to-a-setting.md](../../skills/convert-a-constant-to-a-setting.md): one line in the service's `*.settings.ts`, a
reader at the moment of use, the old constant deleted, a spec, and the translated title and description in
`apps/claw-frontend/src/lib/i18n/locales/registry-setting-text/<scope>.ts` (a guard test fails without them). A money number needs the written
trade-off note and a three-lens panel first.
