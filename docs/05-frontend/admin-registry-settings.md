# Admin registry settings page (frontend)

Frontend half of [ADR-295](../13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md) and
[rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md). One generic page,
`/admin/settings/[scope]` (`scope` is a service name; `auth`, `payment`, `routing` and `chat` have a registry so far), lists the setting
definitions a service serves and edits them one key at a time. A new setting appears on the page with no
frontend change: the server sends the definition.

## Translated setting text

The server sends each setting's title (its key), description, group and unit in English. The page shows them in the reader's language from a frontend dictionary (`src/lib/i18n/locales/registry-setting-text/` per scope, `registry-setting-group-translations.ts`, `registry-setting-unit-translations.ts`), looked up by `utilities/registry-settings-text.utility.ts`. A missing entry falls back to the server's English (a missing title to the raw key, which always stays as a small line under the title). Number and unit render in an LTR `<bdi>` so right-to-left languages read "30000 ms". A new scope is one more block plus one row in the guard's `SCOPES` list; `src/lib/i18n/__tests__/registry-setting-text-guard.test.ts` fails when a key, group or unit has no text in any of the 13 locales.

## Contract

The wire shapes are `packages/shared-settings/src/schemas/setting-contract.schemas.ts`. The frontend does not
depend on that package (a new dependency would touch the Dockerfile and the Next config), so it mirrors the wire
strings in `enums/registry-setting.enum.ts` and `types/registry-settings.types.ts`. Change them together.

Routes the repository calls (`repositories/admin/registry-settings.repository.ts`, base in
`constants/registry-settings.constants.ts`, `REGISTRY_SETTINGS_API_BASE`):

| Call                                       | Body                                         | Answer                        |
| ------------------------------------------ | -------------------------------------------- | ----------------------------- |
| `GET /admin/tunable-settings`              |                                              | `{ scope, items: Setting }`   |
| `PUT /admin/tunable-settings/:key`         | `{ value, reason, expectedVersion }`         | the updated setting           |
| `DELETE /admin/tunable-settings/:key`      | `{ reason, expectedVersion }` (request body) | the reset setting             |
| `GET /admin/tunable-settings/:key/history` |                                              | history entries, newest first |

`:key` is the full key (`auth.someName`), URL-encoded. The prefix stays under `/admin/settings` so the existing
gateway rule reaches auth-service. If the backend serves other paths, change the base constant and the two
path helpers in the repository only. The base is per scope (`REGISTRY_SETTINGS_API_BASES`): `auth` is
`/admin/tunable-settings`, `payment` is `/admin/billing/tunable-settings` (nginx sends that prefix to payment-service, ADR-297), `routing` is `/routing/tunable-settings` (the `/routing` prefix already reaches routing-service) and `chat` is `/admin/chat/tunable-settings` (a nginx location for chat-service, ADR-298).

## What the page does

- **List** grouped by the definition's `group` (category): key, description, value with unit, default, the
  allowed range, version, and badges (danger tier, default or changed, "next run", no definition).
- **Edit** (dialog): the control comes from the definition: switch for `bool`, a select of `options` for
  `enum`, the shared chat `ModelPicker` for `model_id` (rule 71; the stored id is selected under any spelling,
  one the catalogue no longer offers stays visible and marked), a number box for `int`, `bigint`, `float`,
  `duration_s`, `micro_usd`. Anything else (an orphan row, an enum with no options) shows an "unsupported"
  line and no edit button.
- **Validation** (`utilities/registry-settings.utility.ts`) uses only the `min`, `max` and `options` the server
  sent: type, whole numbers, then the bounds (exact `BigInt` compare for bigint and money). **No bound is written
  in the frontend.** The server checks again and its sentence for a refused value is shown as given.
- **Reason** is required for every write in the screen; the server also demands at least ten characters for a
  `dangerous` key and says so if the text is too short.
- **Version**: the save sends `expectedVersion` (the version the admin saw). A 409 (`SETTING_VERSION_CONFLICT`)
  shows "changed by someone else" with a Reload button that refetches the scope and closes the dialog.
- **Danger tier**: a `caution` or `dangerous` key asks for a confirmation (`ConfirmDialog`) after the value and
  reason pass, before anything is sent.
- **Reset to default**: a dialog with a reason; `DELETE` with the version. Not offered for a row already at its
  default.
- **History**: a sheet per key (`action`, old and new value, reason, actor, time).

## Permissions

Route: `ADMIN_SYSTEM_VIEW` (`ROUTE_PERMISSIONS`, prefix `ROUTES.ADMIN_SETTINGS`). Write controls: the page
asks `can(Permission.ADMIN_SETTINGS_MANAGE)` (frontend enum mirror of `@claw/shared-types`) and the row's own
`canEdit` from the server (a key may need a stricter permission). A viewer sees values, defaults and history, a
read-only line, and no edit or reset button.

## Files

`app/(portal)/admin/settings/[scope]/page.tsx` (view), `components/admin/registry-settings/*`,
`hooks/admin/use-registry-*.ts` (page controller, list and history queries, shared write mutation, edit and
reset forms, draft, model field), `utilities/registry-settings*.utility.ts`, query keys
`queryKeys.admin.registrySettings(scope)` and `registrySettingHistory(scope, key)`, strings
`registrySettings.*` and `nav.adminSettings` (`lib/i18n/locales/registry-settings-translations.ts`, 13 locales).
Tests: the page test, `utilities/__tests__/registry-settings.utility.test.ts` and
`lib/i18n/__tests__/registry-settings-translations.test.ts`.

## Not done

- `modelRole` is sent by the server but not used to narrow the picker (every chat model is listed; the server
  checks the choice against the catalogue on write).
- No scope index page: the sidebar opens `/admin/settings/auth`; another scope is reached by its address.
- No test compares the mirrored wire enums with `@claw/shared-settings`.

Routing scope text: `registry-setting-text/routing.ts` carries the title, description, group and unit of every routing key in all 13
languages (nine keys since `routing.syncedPriceMaxChangeFactor`, which sits in group "Providers" with unit "count"; `routing.cloudRouterMaxCandidates` is in group "Route planner", unit "entries"); the guard test fails when a key has none.
Payment scope text: `registry-setting-text/payment.ts` also covers `payment.automaticRefundRetryBaseMs` and `payment.planCatalogCacheTtlMs`
(seven keys in all, ADR-299); the refund key sits in the existing "Lifecycle" group.
Chat scope text: `registry-setting-text/chat.ts` covers thirteen keys now; five more (`modelResearchSearchesPerRun`, `pluginCallsPerTurn`,
`mediaToolCallsPerAnswer`, `researchPlannerMaxPages`, `providerBreakerOpenMs`) brought two new groups into
`registry-setting-group-translations.ts`, and the guard test's scope table lists them.
