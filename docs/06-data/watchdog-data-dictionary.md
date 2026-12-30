# Security Watchdog data dictionary

**What this is for:** every MongoDB collection of the Security Watchdog and every field in it.

**Who reads it:** a developer writing a query or adding a field, and an operator looking at the database directly.

Database: `claw_security_watchdog` (`WATCHDOG_MONGO_DB`), on the watchdog's own Mongo. No other service reads it. How data moves between these collections is in the [data flow](../03-architecture/watchdog-data-flow.md).

## Collections

| Collection                         | One row is                                  | Written by                       | Expires                           |
| ---------------------------------- | ------------------------------------------- | -------------------------------- | --------------------------------- |
| `watchdog_events`                  | One thing a watcher saw                     | every watcher                    | 90 days, archived first           |
| `watchdog_alerts`                  | One thing an admin should look at           | alerting                         | Never                             |
| `watchdog_actions`                 | One action taken (today: by fail2ban)       | fail2ban watcher                 | 90 days, archived first           |
| `watchdog_findings`                | A remembered baseline entry (or AI verdict) | log, host and cert-vuln watchers | Verdicts 90 days; baselines never |
| `watchdog_heartbeat_history`       | A watcher's state at one moment             | HTTP server                      | 90 days (TTL index)               |
| `watchdog_alert_triage`            | Notes, snooze and resolution of one alert   | triage                           | Never                             |
| `watchdog_suppressions`            | One "do not tell me about this" rule        | triage                           | Rules expire; rows stay           |
| `watchdog_triage_audit`            | Who changed what in triage                  | triage                           | Never                             |
| `watchdog_notify_state`            | When each scheduled message last went       | notifications                    | A few documents                   |
| `watchdog_send_outbox`             | One failed message waiting for a retry      | notifications                    | Until sent or given up            |
| `watchdog_log_chain`               | One link of the tamper-evident hash chain   | self-protection                  | About the newest 200,000          |
| `watchdog_log_chain_marks`         | Where the chain starts and how far it got   | self-protection                  | Single document                   |
| `watchdog_mcp_feed_cursor`         | Where the MCP feed was read up to           | MCP watcher                      | Single document                   |
| `watchdog_settings`                | The two admin switches                      | admin settings                   | Single document                   |
| `watchdog_poller_state`            | Alert poller position; backfill done mark   | alerting, explorer               | Two documents                     |
| `watchdog_model_config`            | The model choice for one AI role            | admin settings                   | Never                             |
| `watchdog_alert_evidence`          | The log lines saved around one alert        | evidence collector               | 90 days, archived first           |
| `watchdog_tunable_settings`        | One adjustable watchdog cap                 | admin settings                   | Never                             |
| `watchdog_tunable_setting_history` | One past value of a cap                     | admin settings                   | Never                             |

## `watchdog_events`

| Field         | Type              | Meaning                                                                                              |
| ------------- | ----------------- | ---------------------------------------------------------------------------------------------------- |
| `_id`         | ObjectId          | Mongo's own id                                                                                       |
| `id`          | string (UUID)     | The event's id                                                                                       |
| `domain`      | string            | `log`, `network`, `nginx`, `container`, `mcp`, `db-postgres`, `db-redis`, `db-mongo`, `cert`, `vuln` |
| `severity`    | string            | `info`, `suspicious`, `confirmed-threat`                                                             |
| `source`      | string            | Who or what it is about: an address, a file, a service                                               |
| `detectedAt`  | string (ISO 8601) | When it was seen. A string, not a date                                                               |
| `summary`     | string            | One plain sentence                                                                                   |
| `rawEvidence` | object            | Details; shape depends on the kind                                                                   |

### `rawEvidence`

| Field                                      | Meaning                                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `kind`                                     | What was detected. Always present. See the [detector catalog](../04-backend/watchdog-detector-catalog.md)            |
| `outcome`                                  | What the server answered (table below). Web findings, and [a few others](../04-backend/watchdog-outcome-coverage.md) |
| `filePath`                                 | Log findings only: the file the line came from                                                                       |
| `check`, `failedHalves`, `status`, `error` | A failed self-test (`monitoring-gap` from `watchdog-self-test`)                                                      |
| `evidence`                                 | Log findings: the detector's details                                                                                 |

Other watchers put their own fields directly in `rawEvidence` (for example `jail`, `ip`, `failures` for a fail2ban ban).

### `rawEvidence.evidence` for an HTTP request

Request text is typed by the sender. It is redacted and cut before it is stored. It stays hostile text.

| Field                     | Meaning                                                                         |
| ------------------------- | ------------------------------------------------------------------------------- |
| `method`                  | HTTP method                                                                     |
| `path`                    | Path and query, at most 600 characters                                          |
| `status`                  | HTTP status; null when the line had none                                        |
| `bytesSent`               | Response body size; null when unreadable                                        |
| `outcome`                 | Same value as `rawEvidence.outcome`                                             |
| `referer`, `userAgent`    | At most 300 characters                                                          |
| `line`                    | The log line, at most 1600 characters                                           |
| `requestId`               | nginx request id (newer log format only)                                        |
| `upstream`                | Address of the service that answered (newer format only)                        |
| `host`                    | Host header asked for (newer format only)                                       |
| `requestTime`             | Seconds taken (newer format only)                                               |
| `categories`              | Signature findings: attack families matched, such as `sqli` or `path-traversal` |
| `matches`                 | Signature findings: each `{ category, part, pattern, weak }`                    |
| `scanner`                 | Name of a recognised scanning tool, if any                                      |
| `probeFamily`             | Known probe set, if any: `{ id, name, cves }`                                   |
| `priorSuccess`            | Every web finding: whether this address had been let in before this request     |
| `researchScanner`         | Web findings from a published research-scanner range: the vendor's name         |
| `responseSize`            | Served SQL or script injection: this answer's size next to the path's usual one |
| `distinctPaths`, `spanMs` | `path-sweep` and `slow-scan`: how many paths, over how long (with sample paths) |
| `attackSign`, `attackAt`  | `large-response-after-attack`: what the earlier attack was, and when            |
| `logToAlertSeconds`       | `self-probe`: seconds from the log line to the event                            |
| `unparsedLines`, `sample` | `monitoring-gap` for unreadable log lines: count and one example                |

### Outcome values

| Value             | Meaning                                 | Content returned? |
| ----------------- | --------------------------------------- | ----------------- |
| `refused-at-edge` | nginx refused it by policy              | No                |
| `rate-limited`    | The request budget refused it           | No                |
| `refused`         | nginx or the application said no        | No                |
| `not-found`       | Nothing there                           | No                |
| `redirected`      | Sent somewhere else                     | No                |
| `served`          | Content was returned. Check what it was | Yes               |
| `server-error`    | The request made something fail         | Needs a person    |
| `unknown`         | Status unreadable, or client hung up    | Treat as unsafe   |

Indexes: `detectedAt`; `domain`, `source`, `rawEvidence.kind` each with `detectedAt`; `id`; a text index on `summary`, `source`, `rawEvidence.kind`.

## `watchdog_alerts`

Many identical events, or one attack run, make one alert.

| Field                  | Type            | Meaning                                                                                |
| ---------------------- | --------------- | -------------------------------------------------------------------------------------- |
| `_id`                  | string (UUID)   | Alert id                                                                               |
| `findingId`            | string, unique  | `event-key:<hash>` for event alerts (campaigns add `:<event id>`); else the verdict id |
| `dedupeKey`            | string          | Hash that identical events fold onto                                                   |
| `kind`                 | string          | Detector kind. Absent on old rows                                                      |
| `category`             | string          | `threat` or `monitoring-gap`                                                           |
| `severity`             | string          | `high` (email at once) or `low` (digest)                                               |
| `recommendedAction`    | string          | `alert` or `auto-act`. Event alerts are always `alert`                                 |
| `explanation`          | string          | The sentence shown. For a request alert, the latest one                                |
| `confidence`           | number 0 to 1   | Event alerts: 1 for a confirmed threat, 0.5 otherwise                                  |
| `isLikelyRealThreat`   | boolean or null | true for a confirmed threat; null when not judged                                      |
| `domain`, `source`     | string or null  | Copied from the event                                                                  |
| `detectedAt`           | date or null    | The first event's time                                                                 |
| `firstSeenAt`          | date            | First event folded in                                                                  |
| `lastSeenAt`           | date            | Latest event folded in                                                                 |
| `lastEventId`          | string          | Latest event's `id`; used so nothing is counted twice                                  |
| `occurrenceCount`      | number          | How many events were folded in                                                         |
| `outcome`              | string          | The outcome of the latest event that has one                                           |
| `outcomeCounts`        | object          | Count per outcome, for example `{ "refused": 40, "served": 1 }`                        |
| `campaign`             | object          | Grouped attack runs only (below)                                                       |
| `campaignLabel`        | string          | The name used in the campaign sentence                                                 |
| `status`               | string          | Delivery status (below)                                                                |
| `emailSentAt`          | date or null    | When the immediate email left                                                          |
| `digestBatchId`        | string or null  | Which digest it went in                                                                |
| `acknowledged`         | boolean         | Closed by someone                                                                      |
| `acknowledgedAt`       | date or null    | When                                                                                   |
| `acknowledgedByUserId` | string or null  | Admin id, or `system` for an auto-closed monitoring gap                                |
| `resolvedReason`       | string or null  | `not-seen-for-6h` when auto-closed; cleared if it comes back                           |
| `createdAt`            | date            | When the alert row was made                                                            |
| `renotifiedAt`         | date            | When the one reminder was sent. Absent if never                                        |
| `suppressed`           | boolean         | `stored` because a suppression rule covered it                                         |
| `emailHeld`            | boolean         | Over the hourly message limit; goes in the summary message                             |

### `campaign`

A campaign groups `suspicious` requests that got no content: same family, within a quiet gap of `WATCHDOG_CAMPAIGN_WINDOW_MINUTES` (10). A served, failed, unknown or confirmed request always gets its own alert. A campaign runs at most 24 hours; a scan still going then starts the next one.

| Field         | Type     | Meaning                                                            |
| ------------- | -------- | ------------------------------------------------------------------ |
| `family`      | string   | Probe family id, or the detector kind when no known family matched |
| `requests`    | number   | Requests in the run                                                |
| `paths`       | string[] | Distinct paths, at most 20                                         |
| `sources`     | string[] | Addresses; stored up to 1000, the API and emails show 20           |
| `sourceCount` | number   | Number of distinct addresses stored                                |
| `startedAt`   | date     | First request                                                      |
| `lastAt`      | date     | Latest request                                                     |
| `noise`       | boolean  | true while every request was refused at the edge                   |

### `status`

| Value          | Meaning                                     |
| -------------- | ------------------------------------------- |
| `pending`      | Not sent yet                                |
| `emailed`      | Immediate email sent                        |
| `digesting`    | Picked for a digest; sending or retrying    |
| `digested`     | Sent in a digest                            |
| `stored`       | Kept, nothing sent                          |
| `email-failed` | Immediate send failed; may still be retried |

Indexes: `findingId` (unique), `dedupeKey`, `status + severity + createdAt`, `acknowledged + createdAt`, `source + lastSeenAt`, `campaign.family + domain + lastSeenAt`, `campaign.sources + campaign.family + lastSeenAt`, `campaign.paths + campaign.family + lastSeenAt`.

## `watchdog_actions`

Today only the fail2ban watcher writes here. The auto-action code has the same shape but is not running.

| Field                | Type         | Meaning                                                                                                                        |
| -------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`                 | string       | Record id. For fail2ban a stable hash, so a replay adds nothing                                                                |
| `actionId`           | string       | Groups the records of one action                                                                                               |
| `findingId`          | string       | The event or verdict it belongs to                                                                                             |
| `domain`             | string       | `network` for fail2ban                                                                                                         |
| `source`             | string       | Who reported it                                                                                                                |
| `actionType`         | string       | `fail2ban-ban`, `fail2ban-unban`, `fail2ban-ban-burst`, `fail2ban-unban-burst`, or an auto-action type                         |
| `actionSource`       | string       | `fail2ban`. Absent on auto-action rows                                                                                         |
| `target`             | string       | Address (or "N addresses" for a burst)                                                                                         |
| `confidence`         | number       | 1 for fail2ban                                                                                                                 |
| `correlatedDomains`  | string[]     | Auto-action: other watchers that agreed                                                                                        |
| `correlatedEventIds` | string[]     | Auto-action: their events                                                                                                      |
| `decidedAt`          | date         | When it happened                                                                                                               |
| `dryRun`             | boolean      | true means nothing real was done                                                                                               |
| `status`             | string       | `dry-run`, `executed`, `undo-executed`, `undo-failed`, `execution-failed`, `rejected-not-whitelisted`, `rejected-guard-failed` |
| `justification`      | string       | Why, in words                                                                                                                  |
| `undoAfterMs`        | number       | Planned undo delay; 0 for fail2ban                                                                                             |
| `undoScheduledAt`    | date or null | Auto-action only                                                                                                               |
| `undoExecutedAt`     | date or null | Auto-action only                                                                                                               |
| `error`              | string       | Failure message, if any                                                                                                        |

Index: `decidedAt`.

## `watchdog_findings`

Holds two unrelated things.

**Baselines** (what is already known, so it is not reported again). Tell them apart by `watcher` and `kind`.

| `watcher` / `kind`                  | Other fields                                                             |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `log` / `auth-ssh-source-baseline`  | `key` (`user@source`, or `*` meaning "initialised"), `firstSeenAt`       |
| `host` / `ssh-login-baseline`       | `key`, `firstSeenAt`                                                     |
| `cert-vuln` / `vuln-baseline-entry` | `key`, `advisoryId`, `packageName`, `severity`, `service`, `firstSeenAt` |

**AI verdicts.** The AI pipeline is not started, so there are none today. Shape: `id`, `domain`, `source`, `recommendedAction` (`none`, `alert`, `auto-act`), `confidence`, `summary`, `detectedAt` (date), `evidence` (`originalEventSummary`, `rawEvidence`, `isLikelyRealThreat`, `aiAnalysisFailed`, `roleResults`), and optionally `proposedAction` (`type`, `target`).

## `watchdog_heartbeat_history`

A row is written when a watcher's state or reason changes, plus one sample every 5 minutes.

| Field      | Type           | Meaning                               |
| ---------- | -------------- | ------------------------------------- |
| `_id`      | string (UUID)  | Row id                                |
| `at`       | date           | When                                  |
| `domain`   | string         | Watcher                               |
| `state`    | string         | `active`, `idle`, `silenced`          |
| `reason`   | string or null | Short code for why it is idle         |
| `message`  | string         | The same in words                     |
| `severity` | string         | Severity class shown on the dashboard |
| `trigger`  | string         | `change` or `sample`                  |

Indexes: TTL on `at`; `domain`, `state`, `severity` each with `at`.

## `watchdog_alert_triage`

One document per alert that was ever triaged.

| Field        | Meaning                                                                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`        | The alert id                                                                                                                                                                          |
| `notes`      | List of `{ id, text, authorId, at }`; the newest 100 are kept; text up to 1000 characters                                                                                             |
| `snooze`     | `{ until, authorId, at }`                                                                                                                                                             |
| `resolution` | `{ resolution, reason, authorId, at, kind, pattern }`. `resolution` is `false-positive` or `handled`. `kind` and `pattern` are copied so the false-positive report outlives the alert |

## `watchdog_suppressions`

A rule can never hide a `served`, `server-error` or `unknown` outcome, or a tamper signal.

| Field        | Meaning                                       |
| ------------ | --------------------------------------------- |
| `_id`        | Rule id                                       |
| `kind`       | Detector kind it covers                       |
| `source`     | Only this source; null means any              |
| `pathPrefix` | Only paths starting with this; null means any |
| `reason`     | Why, as the admin typed it                    |
| `authorId`   | Who made it                                   |
| `createdAt`  | When                                          |
| `expiresAt`  | When it stops (at most 90 days)               |
| `revokedAt`  | When it was switched off early, or null       |
| `revokedBy`  | Who switched it off, or null                  |
| `hits`       | How many alerts it has covered                |

## `watchdog_triage_audit`

Append only.

| Field       | Meaning                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| `id`        | Entry id                                                                                               |
| `action`    | `note-added`, `snoozed`, `resolved`, `bulk-acknowledged`, `suppression-created`, `suppression-revoked` |
| `targetIds` | Alerts or rules changed                                                                                |
| `adminId`   | Who                                                                                                    |
| `at`        | When                                                                                                   |

## `watchdog_send_outbox`

Messages that failed on every channel and wait for a retry (`src/notify/send-outbox.ts`): `message` (type `alert`,
`reminder`, `digest` or `report`, with what to send and any digest `batchId`), `failures`, `nextAttemptAt`. A row is
deleted when it is picked up and written again only if that retry fails; after 5 retries it is dropped.

## `watchdog_notify_state`

| Field | Meaning                                    |
| ----- | ------------------------------------------ |
| `_id` | `digest`, `digest-early` or `weekly`       |
| `at`  | Last time it was sent (or the clock began) |

## `watchdog_log_chain`

One entry per stored event. See the [data flow](../03-architecture/watchdog-data-flow.md#hash-chain).

| Field        | Meaning                                                               |
| ------------ | --------------------------------------------------------------------- |
| `seq`        | Position, no gaps (unique index). Pruning removes the lowest          |
| `kind`       | `watchdog-event` or `watchdog-action`                                 |
| `recordedAt` | When the entry was written                                            |
| `payload`    | For an event: `eventId`, `domain`, `severity`, `detectedAt`, `digest` |
| `prevHash`   | Hash of the entry before (64 zeros for the very first)                |
| `hash`       | SHA-256 over `seq`, `kind`, `recordedAt`, `payload`, `prevHash`       |

## `watchdog_log_chain_marks`

| Field           | Meaning                                    |
| --------------- | ------------------------------------------ |
| `_id`           | `chain-marks`                              |
| `startSeq`      | First position still kept                  |
| `startPrevHash` | The `prevHash` that first entry must carry |
| `headSeq`       | Highest position ever written              |
| `headHash`      | Its hash                                   |

## `watchdog_mcp_feed_cursor`

| Field         | Meaning                        |
| ------------- | ------------------------------ |
| `_id`         | `plugin-service-activity-feed` |
| `invocations` | Cursor of the tool-call stream |
| `servers`     | Cursor of the server stream    |
| `savedAt`     | Last save                      |

## Auto-block and AI collections (ADR-282)

| Collection                   | One document is               | Fields                                                                                                                                                                                                                                                    | Kept                    |
| ---------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `watchdog_blocks`            | one decision about an address | `id`, `address`, `status` (active, lifted, expired, skipped), `kind`, `reason`, `eventId`, `requests`, `createdAt`, `expiresAt`, `endedAt`, `endedByUserId`, `skipReason`, `accountIds` (accounts auth-service blocked with it; absent before 2026-12-30) | not archived or deleted |
| `watchdog_admin_addresses`   | an address an admin used      | address and last time seen                                                                                                                                                                                                                                | expires by TTL index    |
| `watchdog_response_settings` | the auto-block switch         | `_id: "auto-block"`, `enabled`, who and when. No document means on                                                                                                                                                                                        | one                     |
| `watchdog_ai_settings`       | the AI settings               | `_id: "alert-analysis"`, `enabled`, provider, model, who and when. No document means off. Old rows also hold an unused cap and prices                                                                                                                     | one                     |
| `watchdog_ai_usage`          | the AI call throttle          | `_id: "model-calls"`, `recentCalls`: start times of the last 30 calls. Older per-day spend rows are no longer read                                                                                                                                        | not deleted             |
| `watchdog_ai_analyses`       | the analysis of one alert     | `alertId`, status, verdict or failure, model, time. `requestedByUserId` is null; old rows may name an admin and hold a cost                                                                                                                               | not deleted             |

## `watchdog_settings`

| Field                         | Meaning                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| `_id`                         | Fixed singleton id                                                                 |
| `rowLevelFlaggingEnabled`     | Admin switch (dashboard, Heartbeats page). The Postgres watcher uses it once saved |
| `rowLevelFlaggingSetAt`       | When an admin saved the switch. Absent: the watcher uses the environment variable  |
| `rowLevelFlaggingSetByUserId` | Who saved it                                                                       |
| `autoActionEnabled`           | Admin switch, default false. The executor reads the environment variable, not this |
| `autoActionConfirmedByUserId` | Who confirmed turning it on                                                        |
| `autoActionConfirmedAt`       | When                                                                               |
| `updatedByUserId`             | Last editor                                                                        |
| `createdAt`, `updatedAt`      | Dates                                                                              |

## `watchdog_model_config`

| Field                    | Meaning                            |
| ------------------------ | ---------------------------------- |
| `_id`, `role`            | The AI role; one document per role |
| `primary`                | `{ connector, model }`             |
| `fallbacks`              | List of the same                   |
| `updatedByUserId`        | Last editor                        |
| `createdAt`, `updatedAt` | Dates                              |

The AI pipeline's reader expects `provider` instead of `connector`. Reconcile that before starting the pipeline.

## `watchdog_alert_evidence` (ADR-333)

One document per alert, written once: a second write for the same alert changes nothing. Names from
`src/evidence/evidence.constants.ts`, fields from `AlertEvidenceDocument` in `evidence.types.ts`.

| Field         | Meaning                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `_id`         | The alert id. One snapshot per alert                                                                                |
| `state`       | `pending`, `collecting`, `collected`, `partial`, `unavailable` or `skipped`                                         |
| `reason`      | Null, or `not-configured`, `service-unreachable`, `timeout`, `bad-response`, `hourly-cap`, `too-old`, `store-error` |
| `eventAt`     | When the alert's event happened; the window is read around it                                                       |
| `dueAt`       | When the snapshot may be collected (the event plus the delay)                                                       |
| `createdAt`   | When the row was written; the hourly cap counts rows newer than an hour before now with state not `skipped`         |
| `claimedAt`   | When a collector took it; null while `pending`. A claim older than 5 minutes is stale                               |
| `collectedAt` | When the read finished; null before that                                                                            |
| `requestId`   | The request id searched for, when the alert had one                                                                 |
| `source`      | The address searched for                                                                                            |
| `database`    | The database whose error was searched for, when kept as `service-error`                                             |
| `attempts`    | How often it was claimed; at the cap it becomes `unavailable`                                                       |
| `rows`        | The kept log rows. A `LogRow` plus `match` (`request-id`, `source-address`, `service-error`)                        |
| `truncated`   | True when the size or row cap cut the answer (`partial`)                                                            |

A `LogRow` holds `time`, `service`, `level` and, when the line had them, `status`, `method`, `route`,
`requestId`, `userId`, `username`, `email`, `ip`, `code` and `statement` (`{ verb, tables }`). Each text field is cut
at 256 characters, at most 8 table names are kept, and only allowlisted fields are stored: never a raw line.

## `watchdog_tunable_settings`

One document per key, keyed by the setting name. The watchdog's Mongo is a single node, so there are no transactions:
a version check keeps two writers apart and the history row is written just after the value
(`evidence-settings.store.ts`). Eight keys, all `watchdog.evidence.`:
`enabled`, `delaySeconds`, `windowSeconds`, `maxRows`, `maxKilobytes`, `maxPerHour`, `timeoutSeconds`, `maxAttempts`.

| Field         | Meaning                                                            |
| ------------- | ------------------------------------------------------------------ |
| `_id`         | The setting key, e.g. `watchdog.evidence.maxRows`. One row per key |
| `value`       | The current value; a number, or true/false for `enabled`           |
| `version`     | Counts the writes. A write must name the version it saw            |
| `updatedAt`   | When it was last written                                           |
| `updatedBy`   | Which admin wrote it                                               |
| `defaultHash` | Hash of the default, so a return to the default can be recognised  |

## `watchdog_tunable_setting_history`

One document per change of a cap. Read newest first, the API returns the newest 50 per key.

| Field       | Meaning                               |
| ----------- | ------------------------------------- |
| `key`       | The setting key the row is about      |
| `value`     | The value written, or the one removed |
| `version`   | The version that write produced       |
| `updatedBy` | Which admin made the change           |
| `createdAt` | When, as an ISO 8601 string           |
