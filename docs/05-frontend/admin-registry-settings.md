# Admin registry settings page (frontend)

Frontend half of [ADR-295](../13-adr/adr-295-business-and-operational-numbers-are-registry-settings.md) and
[rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md). One generic page,
`/admin/settings/[scope]` (`scope` is a service name; `auth`, `payment`, `routing`, `chat`, `threads`, `thread-generation`, `file` and `research` have a registry so far; a scope may hold a hyphen), lists the setting
definitions a service serves and edits them one key at a time. A new setting appears on the page with no
frontend change: the server sends the definition.

## Translated setting text

The server sends each setting's title (its key), description, group and unit in English. The page shows them in the reader's language from a frontend dictionary (`src/lib/i18n/locales/registry-setting-text/` per scope, `registry-setting-group-translations.ts`, `registry-setting-unit-translations.ts`), looked up by `utilities/registry-settings-text.utility.ts`. A missing entry falls back to the server's English (a missing title to the raw key, which always stays as a small line under the title). Number and unit render in an LTR `<bdi>` so right-to-left languages read "30000 ms". A new scope is one more text file, one entry in `REGISTRY_SETTINGS_API_BASES` and one row in the guard's `SCOPES` list; `src/lib/i18n/__tests__/registry-setting-text-guard.test.ts` fails when a key, group or unit has no text in any of the 13 locales, when an API base has no setting text under its key prefix, when the bases and the guard rows differ, and when a service ships a `*.settings.ts` registry file the guard does not list.

The `incident` scope (claw-incident-service, ADR-229) was added this way: `registry-setting-text/incident.ts`, its groups and
units, and its API base. Its page shows an error, not values, on a host that does not run that optional service.

The self-healing repair settings (`incident.fix*`, group "Fix requests") are in the same file in all 13 locales: when an error may
become a fix request, how many may be open, how often one is tried, and the money and computer limits of one repair. They are
shown to admins only and change nothing while self-healing is switched off.

The routing settings include a "Speed modes" group with the Thorough price ceiling.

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
`/admin/tunable-settings`, `payment` is `/admin/billing/tunable-settings` (nginx sends that prefix to payment-service, ADR-297), `routing` is `/routing/tunable-settings` (the `/routing` prefix already reaches routing-service) `chat` is `/admin/chat/tunable-settings` (a nginx location for chat-service, ADR-298), `threads` is `/admin/threads/tunable-settings`, `thread-generation` is `/admin/thread-generation/tunable-settings`, `file` is `/files/admin/tunable-settings` and `research` is `/admin/research/tunable-settings` (the last four are the paths the frontend calls; the edge and each service's controller must serve them, see the Not done list).

Since 2026-12-25 the scope `agent` (agent-service) is served under `/agent/admin/tunable-settings`; the `/agent` prefix
already reaches that service. Its texts are in `registry-setting-text/agent.ts`. The first key is
`agent.desktopControlAllowed`, off by default.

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
(seven keys in all, ADR-299), and `payment.automaticRefundMaxAttempts` and `payment.refundCallSettleMs` (2026-12-25); the refund keys sit in the existing "Lifecycle" group.
Chat scope text: `registry-setting-text/chat.ts` covers thirteen keys now; five more (`modelResearchSearchesPerRun`, `pluginCallsPerTurn`,
`mediaToolCallsPerAnswer`, `researchPlannerMaxPages`, `providerBreakerOpenMs`) brought two new groups into
`registry-setting-group-translations.ts`, and the guard test's scope table lists them. The three coding-agent keys `agentToolResultMaxChars`, `agentToolResultsWindowPercent` and `agentToolResultsMaxTokens` (ADR-325 amendment 2) have a title and description in all 13 locales there.

Threads, Thread generation, File and Research scope text (ADR-300): four more files in `registry-setting-text/` (`threads.ts` with three keys:
`maxActiveGenerationsPerOwner` in "Generation", `formatAttemptsPerDay` in "Formatting" and `commentsPerMinute` in "Community"; `thread-generation.ts`
with `ownerMaxRunning`, group "Generation", Dangerous; `file.ts` with `chunkedUploadMaxOpenSessionsPerUser`, group "Anti-abuse"; `research.ts` with
`crawlDefaultMaxPages` in "Crawl" and `sourceRetentionDays` in "Retention"), seven titles and seven descriptions in 13 languages. The descriptions say
what the server says: `formatAttemptsPerDay` and the file session cap can only be lowered from 10, `sourceRetentionDays` can only be raised from 30, and a
change applies to the next start, upload or cleanup while running work is kept. New groups Formatting, Community, Crawl and Retention and the new unit
`days` (`registry-setting-group-translations.ts`, `registry-setting-unit-translations.ts`; `generations`, `attempts`, `pages` and `count` already
existed). The scope `thread-generation` has a hyphen: the route pattern (`REGISTRY_SETTING_SCOPE_PATTERN`) already allows it, the key prefix is
`thread-generation.`, the text file is `thread-generation.ts` and `utilities/__tests__/registry-settings.utility.test.ts` pins the pattern. The number and its unit
go through the same LTR `<bdi>` rendering as `ms`; nothing in it changed (not looked at in an Arabic or Persian browser view yet). English text is the service's own sentence (the guard
compares them), and `"too many comments"`, `file-service` and the product word `Thread` stay as written in every language.

## Not done (scopes added with ADR-300)

- The native-speaker review of the Arabic, Persian, Thai and Hindi text (and of the Japanese and Chinese ones) of these seven settings is still pending; the
  other locales were checked by the same translator only. The guard checks that a text exists and was not left in English, not that it is good.
- Not seen in a browser yet: the four new pages (`/admin/settings/threads`, `/thread-generation`, `/file`, `/research`) and a real save (PUT) were not
  exercised, because the nginx locations and the controllers for the last four bases are owned by other slices. The frontend base paths above are the contract
  those slices must serve.

- The 11 `research.deepWorker.*` keys (research-worker container) have text in all 13 locales in `registry-setting-text/research-worker.ts`, group "Deep research worker" and units `jobs`, `%`, `MB`. The guard now reads several settings files per scope (`research.settings.ts` and `deep-worker.settings.ts`), and a file with no row fails the "every settings file has a guard row" test.

- Research fetch retention keys (`research.pageCacheRetentionDays`, `fetchJobRetentionDays`, `fetchRetentionIntervalMs`, `fetchRetentionBatchSize`, `fetchRetentionMaxRowsPerSweep`, group Retention) have text in all 13 locales in `registry-setting-text/research.ts`; machine-translated, native review pending like the rows above.

- 2026-12-18: `research.deepAdmission.pendingWaitMs` (unit `ms`) has text in all 13 locales in `registry-setting-text/research-admission.ts`. The owner's Deep research job type no longer has `searchCalls`, `pageFetches` or `costMicroUsd`; those are admin-only.

## Source catalogue tools (2026-12-18)

The research catalogue section also holds an import panel (paste or file, dry-run preview, errors per line), a catalogue probe run panel (progress polled every 5 s for at most one hour) and a blocked-domains panel. Their texts are in `lib/i18n/locales/research-catalog-tools/` in 13 languages; the seven `research.catalog.probeRun.*` and `probeNightly.*` settings have text in `registry-setting-text/research-catalog.ts`.

- 2026-12-18: the 13 `research.deepJob.*` keys (how a background research job paces, retries and gives up: `failuresBeforeBackoff`, `maxConsecutiveFailures`, `maxResumes`, `maxDryQueries`, `planRetryMs`, `pagesPhaseMs`, `termMinHosts`, `sliceQueries`, `derivedPerRefill`, `sitePerRefill`, `jobTtlHours`, `jobListLimit`, `sourcesShownLimit`) have a title and description in all 13 locales in `registry-setting-text/research-deep-job.ts`. They sit in the existing group "Deep research worker" and use units that already have rows (`failures`, `count`, `searches`, `ms`, `sites`, `hours`, `jobs`, `sources`), so no group or unit row was added. `deep-job.settings.ts` is a sixth research file in the guard's `SCOPES` list; the research registry now holds 182 definitions (`research.settings.spec.ts`). The chat scope needed no new text: its Deep research numbers were already registry keys (`chat.deepResearch*`) and what is left in `deep-research.constants.ts` is names, codes, regexes and capped web-text sizes, each with an `invariant(...)` note.

- 2026-12-30: `research.deepJob.budgetDecisionHours` (24, 1 to 168 hours), the 14th `research.deepJob.*` key: how long a job that used its accepted limit waits for its owner. Text in all 13 locales in the same file.

- 2026-12-31: `research.deepJob.ownerPauseEnabled` (off), `ownerPauseMaxHours` (24) and `ownerPausesPerJob` (3): an owner
  pausing their own job. Group "Deep research worker", units `hours` and `count`, text in all 13 locales.

- 2026-12-30: five more keys for jobs with an accepted limit, all dark, text in all 13 locales: `research.deepHandover.reportReservePercent`
  (the share of a job's own money kept for its report), `research.deepHandover.reportCallMinutes` (how long a grant for one report call is
  good), `research.deepHandover.reportBookingWaitMinutes` (how long the settlement waits for the end of a report call),
  `research.deepOptions.queriesPerLanguage` and `research.deepOptions.queriesPerRound` (searches of one unit of an option).

- 2026-12-31: `auth.deepResearchTopUpMinMicroUsd` (1 dollar, 0.10 to 50): the least one top-up may add. Text in all 13 locales in
  `registry-setting-text/deep-research.ts`.

Research headless-browser text (2026-12-18): `registry-setting-text/research-headless.ts`, merged into the research scope by
`registry-setting-text-translations.ts`, carries `research.headless.recycleAfterPages` (40), `research.headless.recycleRssMb` (1200) and
`research.headless.closeTimeoutSeconds` (5), group "Pages", in 13 languages. They say when research-service asks the research browser to restart
Chromium (after that many pages or past that memory size) and how long a page close may take before a restart is asked for instead.

## A value and its unit (2026-12-25)

`registryValueWithUnit` writes the unit so it agrees with the number (`Intl.PluralRules`); a text value such as a
model id has no unit. The plural (general) word stays in `registry-setting-unit-translations.ts`; the other forms
are in `setting-unit-plural-translations.ts`. A new counted unit needs a row in both. The forms were written by a
model; native review is pending.

The "Coding agent" group also holds the request helper switch, its input limit and its wait time.

## Live answer preview settings (2026-12-30, ADR-337)

`registry-setting-text/chat.ts` carries the title and description of `chat.agentPreviewEnabled`,
`chat.agentPreviewFlushMs` and `chat.agentPreviewMaxEventsPerRun` in all 13 locales. The preview itself is drawn by the
coding agent, not by the web app.

## Deep research admission setting text (2026-12-30)

`registry-setting-text/research-admission.ts` carries the research admission settings in all 13 locales. The retention
description says what the retention sweep now does with a finished job and its charge rows.

## Plan model affordability page (2026-12-30)

`/admin/plans/model-affordability` previews the rule of ADR-350 with any tokens, mix and period, lists per plan the
hidden models and why, and saves per-plan overrides. A model is picked with the chat dropdown. The four numbers
themselves are saved on the settings page. The pricing and FAQ copy in 13 languages says the highest plan has every
model and other paid plans follow their model credit. The preview is per plan: credit a user bought counts for that
user only and is explained in the page text. A finished top-up refreshes model access at once.

## Deep research reuse setting text (2026-12-31)

`research.deepReuse.enabled` and `research.deepReuse.maxAgeHours` have text in all 13 locales in
`registry-setting-text/research-deep-reuse.ts`, group "Deep research reuse"; `deep-reuse.settings.ts` is in the guard's
research row. The research registry holds 209 definitions.

2026-12-31: the chat setting text about thinking tokens now says the user pays for them (ADR-357), in 13 languages.
