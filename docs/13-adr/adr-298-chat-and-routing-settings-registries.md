# ADR-298: chat-service and routing-service host their own settings registries, with eight and seven first keys

- Status: Accepted (2026-12-12). Third and fourth services on `@claw/shared-settings`, after auth and payment ([ADR-295](adr-295-business-and-operational-numbers-are-registry-settings.md), [ADR-297](adr-297-payment-service-hosts-its-own-settings-registry.md)).
- Related: [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md), [rules/19](../../rules/19-logging-observability-and-redaction.md), [rules/59](../../rules/59-chat-surfaces-are-one-pipeline.md), [skill](../../skills/convert-a-constant-to-a-setting.md)

## Trade-off note (rules/76 item 11)

- **Change.** Each service gets the same module auth and payment have (`modules/tunable-settings`: tables `tunable_settings` and
  `tunable_setting_history`, boot seed, cached reader, admin routes, `claw_<service>_settings_*` metrics) and converts its first constants.
  routing-service: `routing.cbFailureThreshold`, `cbFailureWindowMs`, `cbOpenDurationMs`, `plannerTimeoutMs`, `plannerMaxAttempts`,
  `semanticAnalyzerTimeoutMs`, `semanticAnalyzerMaxAttempts` (seven). chat-service: `chat.generationConcurrencyMaxPerUser`,
  `generationConcurrencySlotTtlMs`, `webSearchesPerAnswer`, `webFetchesPerAnswer`, `mediaToolTurnBudget`, `maxPromptTemplatesPerUser`,
  `runtimeV2TransientProviderRetries`, `runtimeV2EmptyResponseRetries` (eight). Every default equals the old constant, so the first deploy
  changes nothing (a spec per service pins each one).
- **Trigger.** Rule 76 (no tunable constant). Touches schema (two tables per service, additive) and two limits that bound abuse or spend
  (the per-user generation cap, the router's breaker), so the note is required.
- **Options.** (1) A registry per service through the shared package (chosen: each service reads its own database, ADR-295). (2) Put the
  chat and routing keys in auth's registry (rejected for the reason in ADR-297: no read access to auth's database, a network call on a hot
  path, two owners per table). (3) Keep constants (rejected: rule 76).
- **Cost.** Two additive migrations (`20261212140000_tunable_settings` in each service), one boot seed each, one reader injected where a
  number is used, a `/metrics` endpoint that routing-service did not have, one scrape job (`claw-routing-settings`), one nginx location
  (`/api/v1/admin/chat`). No frontend screen (the generic page reads the registry) and no env var.
- **Risk if wrong.** The two dangerous groups are the breaker and the per-user generation cap. A breaker that trips on one failure
  (`cbFailureThreshold` 1) drops a provider for a blip; a very high threshold or a long open duration keeps sending traffic to a provider
  that is down or leaves a recovered one unused. A cap of 1 refuses every Compare, Consensus and Escalation run (they fan out several calls
  for one action); 50 lifts the abuse bound. So each has bounds around the old value, a danger level (written reason of ten characters,
  change alert), and a bad stored value is refused and reported, never clamped.
- **Rollback.** `DELETE` the key (the seeded default returns, audited, no deploy). An older image ignores the two tables and reads its
  constants; each migration is `IF NOT EXISTS` and drops nothing. The one env var that goes away (below) was only ever an override of
  the default, so an older image that still reads it behaves as before.
- **Fallback if the registry is down.** The reader serves the last good value; before the first load, or when a stored value is invalid,
  every key serves its default (see the decision on fail mode).
- **Decision.** Option 1, one registry per service.
- **Dissent.** The breaker could stay a constant, because a wrong value changes which provider answers for everyone. Kept as keys because
  the incident that makes an operator want them (a provider flapping that hour) is the moment a release is too slow; bounds, the danger
  level and the alert cover the typo.

## Decisions

- **Every key fails to its default (`failMode` Default), in both services.** The alternative, refusing until the registry loads (the
  checkout lifetime in ADR-297), is right only where a guessed value moves money. Here none does: a router that refused to plan or to trip a
  breaker because a table was unreadable would stop routing, and a chat that refused a turn because a settings table blinked would be a
  worse outage than the number it guards. The default is the number production ran with. Chat additionally reads through
  `readChatSetting`, which returns the default if no reader is wired or the read throws, so a settings problem can never stop a turn.
- **Per-service tables, not one shared registry.** Same reason as ADR-295: a service reads only its own database. The cost is one
  admin path per service: `/api/v1/routing/tunable-settings` (nginx already sends `/api/v1/routing` to routing-service) and
  `/api/v1/admin/chat/tunable-settings` (the bare `/api/v1/admin` prefix is auth's, so nginx got a longer `/api/v1/admin/chat` location,
  same limits as the neighbouring blocks). The frontend maps scope `routing` and scope `chat` to these bases.
- **Permissions as auth's and payment's**: read `ADMIN_SYSTEM_VIEW`, write `ADMIN_SETTINGS_MANAGE`, `@Roles(ADMIN)`, a written reason and
  `expectedVersion`, audit line `settings.changed`. The actor comes from the token, never a body field.
- **Appliance time is stated per key.** The three breaker keys, the planner and analyzer keys, the generation cap and its slot lifetime
  and the prompt-library limit are read at the moment of use (`live`). The research caps, the media budget and the two coding-agent retry
  counts are read when a run starts (`nextRun`): a run in flight keeps the numbers it began with.
- **`MAX_CONCURRENT_GENERATIONS_PER_USER` is gone.** It was read straight from `process.env` in chat-service (never listed in an env
  file, the compose files or the installers), so no env file changed. The cap is now `chat.generationConcurrencyMaxPerUser`
  (default 10, 1 to 50, dangerous). An operator who had set the variable on a host sets the key instead; the variable is ignored.
- **Metrics.** routing-service gets `GET /api/v1/metrics` (internal only, no nginx route), scraped as `claw-routing-settings`
  (`routing-service:4004`, one instance), series `claw_routing_settings_*`, rules `infra/prometheus/rules/routing-settings.rules.yml`
  (`ClawRoutingSettings*`, five alerts) with tests in `rule-tests/routing-settings.rules.test.yml`. chat-service writes
  `claw_chat_settings_*` as one more section of `ChatMediaMetricsService`, so they ride the existing `claw-chat-media` scrape, which
  discovers every replica by DNS: the series are per replica (compare replicas by the loaded fingerprint). No chat alert rules were added
  in this change.
- **No value is ever a label, sample or log field.** Labels are the registry key, the danger level and the loaded-table fingerprint.

## Kept as constants, with the reason

- **routing `SYNCED_PRICE_MAX_CHANGE_FACTOR` and `CLOUD_ROUTER_MAX_CANDIDATES` are not converted yet.** The first is the factor by which a synced price may
  move an existing price before it is held back as a probable parse or unit error (a guard on the money a user is charged); the second is
  how many models the router prompt lists (it decides which models a user can be routed to and billed for). Both need a money panel
  and a billing business document first, as the payment gateway constants did in ADR-297. They stay baselined in the tunables ratchet.
- Every other baselined constant in both services (token estimators, protocol limits, lock ids, the research and media timeouts that sit on
  a provider contract). Moving them is later slices, one concern each ([rule 77](../../rules/77-work-lands-in-small-slices.md)).
- The circuit breaker's own state machine (CLOSED, OPEN, HALF_OPEN) and its in-memory store are unchanged; only the three numbers moved.

## Consequences

- An admin edit reaches routing within the reader's refresh (60 s plus or minus 20 %, per replica) and chat the same way; a
  `nextRun` key reaches the next run. Replicas can disagree for up to that long; the fingerprint metric shows it.
- The unit and spec coverage stays per service; neither chat nor routing was run against a real Postgres migration or a booted app in
  this change (see the QA records).
- The `routing/reliability/constants/reliability.constants.ts` file and the chat generation-concurrency limit utility are deleted.
  Anything that imported `CB_*` or the old chat env name now reads the registry.

## Status

Accepted and built. Not done: the two routing money constants above, a sidebar link to the new scopes (the generic page works by URL),
alert rules for the `claw_chat_settings_*` series.

## Addendum (2026-12-12): five more chat keys

chat-service gains `chat.modelResearchSearchesPerRun` (4, 0 to 20), `chat.pluginCallsPerTurn` (6, 1 to 20), `chat.mediaToolCallsPerAnswer`
(2, 0 to 10), `chat.researchPlannerMaxPages` (12, 1 to 200) and `chat.providerBreakerOpenMs` (600,000, 60,000 to 3,600,000). All are `caution`, `live`
and `failMode: Default`: each one only bounds how much a prompt may act, search, crawl or spend, none moves a balance, and a chat that
refused a turn because a settings table blinked would be a worse outage than the number it guards. Each default is the old constant, read where it is used
through `readChatSetting`; the five old constants are deleted.

- **Invariants kept as constants, now marked.** `PLUGIN_HARD_MAX_CALLS_PER_TURN` (20) and `RESEARCH_PLANNER_MAX_PAGES` (200) are `invariant(security)`: they are
  the ceilings the two keys' maximums equal, so no setting or planner reply can lift them. A new `PROVIDER_BREAKER_STATE_TTL_WINDOWS` (3) is
  `invariant(math)`: the breaker's state key lives for three windows and its probe key for one, both derived from the setting
  (`providerBreakerProbeTtlMs`, `providerBreakerStateTtlMs`), so the three numbers cannot drift apart.
- **Skipped: `RESEARCH_REQUEST_TIMEOUT_MS` (60,000).** It is not one number: it is the sum of the search and fetch budgets (24 s + 36 s), each
  of which must stay strictly larger than research-service's own phase bound (20 s and 30 s). A single editable total could be set below that bound and make chat
  give up on results research-service was about to return. It stays a baselined constant.
- Baseline: the five converted constants and the two newly marked invariants left `tools/tunables/baseline/claw-chat-service.json`.
