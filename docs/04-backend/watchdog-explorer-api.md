# Security watchdog explorer API

Backend of the watchdog explorer (events table, heartbeat history, insights, alerts) and of triage, the dashboard and
the address profile. Code: `apps/claw-security-watchdog/src/{explorer,triage,dashboard,ip-intel}/`.
The search is **Mongo-powered**: MongoDB indexes plus aggregation. There is no Elasticsearch in this stack and none is added.

## Endpoints

All under `/api/admin/watchdog/`; nginx exposes them as `/api/v1/admin/watchdog/*` (an anchored regex in `infra/nginx/locations.conf`
and `nginx.distributed.conf.template`, body cap 16 KB). Auth is the existing admin JWT plus the live session check (401 no/invalid token, 403 not an
admin). Authentication runs before parameter validation. A bad parameter answers 400 `{ code, message, errorCode }` (`errorCode` is kept
for the older routes' shape).

| Method and path                        | Purpose                                                                                  |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET events`                           | search, filter, sort, paginate, facets over `watchdog_events`                            |
| `GET heartbeats`                       | existing bare array; rows gain `severity` and `intervalSeconds`                          |
| `GET heartbeats/history`               | state/reason changes plus 5-minute samples                                               |
| `GET insights?window=24h\|7d\|30d`     | timeline buckets, top lists, anomalies                                                   |
| `GET actions`                          | existing; rows gain `source` (`auto-action`, `fail2ban`, `host`) and `target` (nullable) |
| `GET alerts`, `POST alerts/:id/ack`    | list and acknowledge; list rows may carry `kind`, `outcome`, `outcomeCounts`             |
| `GET alerts/:id`                       | one alert with its request, guidance and context                                         |
| `GET alerts/search`                    | search, filter, sort, paginate, facets over `watchdog_alerts`                            |
| `GET actions/search`                   | the same over `watchdog_actions`                                                         |
| `GET export`                           | one dataset or the report as a file download                                             |
| triage, suppressions                   | [Triage](#triage)                                                                        |
| `GET dashboard`                        | [Dashboard](#dashboard)                                                                  |
| `GET addresses/:ip`                    | [Address profile](#address-profile)                                                      |
| `GET on-call`, `posture`, `ops-status` | [Operations](#operations)                                                                |

`events` parameters: `q`, `severity` (csv of low, medium, high, critical), `verdict` (csv), `outcome` (csv, see [Outcome](#outcome)), `domain` (csv), `source`, `kind`, `category` (`threat` or
`monitoring-gap`), `from`, `to` (ISO 8601), `sort` (`detectedAt` or `severity`), `order` (`desc` default, `asc`), `page`, `pageSize`.
Answer: `{ items:[{id,detectedAt,domain,source,kind,severity,rawSeverity,verdict,outcome,summary,evidence}], total, page, pageSize, totalPages, facets:{severity,domain,source,kind,verdict,outcome} }`.
`source` and `kind` take exactly one value each (compared exactly, no comma list). `evidence` is redacted on the way out.
Facets are `[{value,count}]`, top 20 each; the severity, verdict and outcome facets each ignore their own filter so the counts stay usable as a filter list.
`outcome` is null for an event that is not about a web request, and the outcome facet does not count it.

`heartbeats/history` parameters: `q`, `domain`, `state` (active, idle, silenced), `severity`, `from`, `to`, `sort` (`at`, `domain`, `severity`),
`order`, `page`, `pageSize`. Items: `{id,at,domain,state,reason,message,severity}`; facets: domain, state, severity.

`insights` answer: `{ window, totals:{events,bySeverity}, timeline:[{bucketStart,count,bySeverity}], topSources, topKinds, topDomains, anomalies:[{bucketStart,count,expected,score}] }`.
Buckets: 24h in 1 h, 7d in 6 h, 30d in 1 d, aligned to bucket boundaries; empty buckets are present with count 0. Anomalies: a bucket whose
count is above mean + 3 sigma over all buckets of the window (population standard deviation, plain z-score; `expected` is the mean, `score`
the z-score). A flat window has none.
`topKinds` counts only events that have a kind, so every entry can be used as a filter.

`GET alerts` and `GET actions` (the plain lists) take one parameter, `limit`: a whole number from 1 to 100, default 50;
anything else is 400 `INVALID_LIMIT`.

`alerts/search` parameters: `q`, `severity` (csv of high, low), `status` (csv of pending, emailed, digesting, digested, stored,
email-failed), `domain`, `verdict`, `outcome` (csv), `noise` (see [campaigns](#campaigns)),
`acknowledged` (`false` default, `true`, `all`), `from`, `to` (on `createdAt`), `sort`
(`createdAt` default, `severity`, `lastSeenAt`), `order`, `page`, `pageSize`. Answer is the page shape with facets severity, domain,
status, verdict, outcome (each ignores its own filter). Items are the `GET alerts` summary plus `verdict` and `kind` (nullable). Kind and verdict
come from what the alert stores, so filtering and facets never read events; the returned page alone is completed from each
alert's last event (`$lookup` on `lastEventId`). Alerts written before `kind` was stored got it once at startup
(`alert-kind-backfill.ts`).
`outcome` (the latest answer) and `outcomeCounts` (how many folded requests had each answer) are stored on the alert.

`alerts/:id` takes an alert id (UUID) and answers 404 `WATCHDOG_ALERT_NOT_FOUND` when there is none. Code: `alert-detail.ts`.

```
{ alert,                       // the alerts/search item
  evidence: null | { method, path, status, bytesSent, userAgent, referer, logFile, line,
                     requestId?, upstream?, host?, scanner?,     // present only when recorded
                     matches: [{ category, part, pattern }] },   // null: last event gone, or not a web request
  guidance: null | { title, meaning, falsePositives, check, escalate },   // English, from the detector catalog
  context: { windowHours: 24, relatedAlerts, relatedEvents, bans: [{ at, jail }],
             signedInAt, adminAccessAt },
  logEvidence: { state, reason, collectedAt, truncated, rows } }
```

Counts are for the same source in the last 24 hours, capped at 1000; at most 5 bans. `signedInAt` and `adminAccessAt` say the
address had signed in, or reached an admin route, before this request; they are remembered in memory, so only since the last
restart. Evidence is redacted again on the way out.

`logEvidence` is the snapshot of log lines saved around the alert ([ADR-333](../13-adr/adr-333-an-alert-keeps-a-small-snapshot-of-the-log-lines-around-it.md)).
It is added here only (`search.routes.ts`), so the AI, export and e-mail paths read the detail without these rows; the
rows are redacted again on the way out (`evidence-view.ts`). A store failure still answers 200: the field says
`unavailable` with reason `store-error` instead of throwing.

| Field         | Meaning                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `state`       | `not-taken` (no snapshot for this alert), `pending`, `collecting`, `collected`, `partial`, `unavailable`, `skipped`                                                                                                      |
| `reason`      | Null, or `not-configured`, `service-unreachable`, `timeout`, `bad-response`, `hourly-cap`, `too-old`, `store-error`                                                                                                      |
| `collectedAt` | When the read finished, ISO 8601, or null                                                                                                                                                                                |
| `truncated`   | True when the row or size cap cut the answer (state `partial`)                                                                                                                                                           |
| `rows`        | `[]`, or one object per kept line: `time`, `service`, `level`, `match` and, when the line had them, `status`, `method`, `route`, `requestId`, `userId`, `username`, `email`, `ip`, `code`, `statement: { verb, tables }` |

`match` is `request-id`, `source-address` or `service-error`, so the reader knows why the line was kept. `not-taken`
means the collection was off for this alert, not that the alert was clean.

`actions/search` parameters: `q`, `domain`, `outcome` (csv of SIMULATED, SUCCEEDED, FAILED), `from`, `to` (on the decision time),
`order`, `page`, `pageSize`. Items are exactly the `GET actions` items; facets domain and outcome.

## Search syntax (`q`)

Terms are separated by spaces and all must match. `"quoted phrase"` is one term. `field:value` (the value may be quoted) works for
`source`, `ip` (same as source), `kind`, `domain`, `severity`, `verdict`, `status`, and `outcome` (events and alerts). A leading `-` negates a term or a field. At most 200
characters and 10 terms. `domain`, `severity`, `verdict`, `status`, `outcome` match the whole value; the others match a substring, ignoring case.
An unknown field, or a field the dataset does not have, is searched as literal text. History maps `kind` to the reason and `status` to the
state; actions map `source`/`ip` to the target and the actor, `kind` to the action type and `status` to the outcome or stored status.

## Verdict

`classifyVerdict` (`classify-verdict.ts`, lists in `verdict.constants.ts`), mirrored by `buildVerdictExpression`; the tests prove them equal.
Derived, never stored on events. The kind is `rawEvidence.kind`, else `detectorKind`.

| Verdict     | Meaning                                                                    |
| ----------- | -------------------------------------------------------------------------- |
| incident    | evidence of compromise or success (probe succeeded, new account, tamper)   |
| attack      | hostile, with no sign of success (signatures, failure bursts, bans)        |
| posture     | a configuration weakness (mounts, ports, hba, drift, certificates, vulns)  |
| operational | health of the platform or the monitoring (crash loop, disk, gaps, silence) |
| activity    | unbans and informational facts                                             |

Order: a mapped kind (a joined `a+b` kind takes the gravest part); for events with no kind, a start-anchored summary pattern; the
tamper source is incident; the `vuln` domain is posture; an unmapped confirmed-threat is incident; unmapped info is activity; any other
unmapped event is attack. A new emitter adds its kind to `verdict.constants.ts`.

## Outcome

What the server answered to a web request ([ADR-278](../13-adr/adr-278-watchdog-attack-outcome-and-grouping.md), code
`src/outcome/`).

| Value             | Rule                                                                                                                        | Content returned |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `refused-at-edge` | 444; 403 with `verdict=fake`; 404 on a scanner-probe path; a 4xx nginx answered without asking a service                    | no               |
| `rate-limited`    | 429                                                                                                                         | no               |
| `refused`         | any other 4xx                                                                                                               | no               |
| `not-found`       | any other 404                                                                                                               | no               |
| `redirected`      | 3xx                                                                                                                         | no               |
| `served`          | 2xx                                                                                                                         | yes              |
| `server-error`    | 5xx                                                                                                                         | needs a look     |
| `unknown`         | status unreadable or outside 200 to 599, or 499 (client hung up) after a service may have been asked; never treated as safe | not known        |

## Export

`GET export?dataset=events|alerts|actions|history|report&format=csv|json|md` plus the dataset's filters (`page` and `pageSize` are
ignored). The four datasets give csv or json; `events` also gives `cef` (one CEF line per event, `.cef`) and `ocsf` (a JSON array of
OCSF 1.3.0 Detection Finding objects, class 2004, `.ocsf.json`) for an outside SIEM; `report` gives json or md. Headers: `Content-Type`, `Content-Disposition: attachment;
filename="watchdog-<dataset>-<yyyymmdd-hhmm>.<ext>"` (UTC), `X-Watchdog-Export-Truncated`, `Cache-Control: no-store`,
`X-Content-Type-Options: nosniff`. At most 10000 rows (for the report, 10000 incidents and the top 50 attacks). The report covers
`from`..`to` (default the last 7 days): totals by verdict, outcome, severity, domain and kind (top 20 each), top sources, every incident with its
evidence, top attacks and the number of open alerts (all time).

- The events and alerts files have an `outcome` column.
- CSV quotes every cell (RFC 4180); a cell starting with `= + - @`, tab, CR or LF gets a leading `'`.
- Every exported string is redacted (`export-redact.ts`): values of token, code, key, secret, password and state parameters, auth
  headers, bearer/basic values, JWTs, passwords inside URLs and credential-named properties.
- The Markdown report puts every stored value inside a code span, so it cannot become a link, an image or HTML.
- Each export is logged with the admin id, dataset, format, redacted filters, row count and truncation.

## Operations

Read-only, [ADR-284](../13-adr/adr-284-watchdog-looks-from-outside-and-says-what-needs-action.md). Code: `src/operations/`.
`watchers` is `{allReporting,total,reporting,problems:[{name,state,reason,message,lastReportAt}]}`.

- `GET on-call`: `{generatedAt,watchers,alerts,total,lastDeployment:{at,sha}|null}`. `alerts` are the open ones that need a person
  (high, or served), at most 30.
- `GET ops-status`: `{generatedAt,watchers,exposure:{hostname,report},exploitWatch,deployments:[{at,sha,services,alertsHourBefore,alertsHourAfter}]}`.
  `hostname`, `report` and `exploitWatch` are null until configured or first run.
- `GET posture?month=YYYY-MM` (default this month): `{month,isCurrent,record:{month,computedAt,score,deductions:[{rule,points,count,examples}]}|null,history:[{month,score}]}`.
  A malformed month is 400.

## Signals

Read-only, [ADR-283](../13-adr/adr-283-watchdog-sets-traps-and-watches-sign-ins-secrets-bots-and-outbound-traffic.md). Code:
`src/signals/`. `GET signals?window=24h|7d|30d` (default `24h`, anything else is 400):
`{decoys,sessions,accounts,signInFeed:{lastSuccessAt,error},secrets,responseScan,rateLimits:{budgets,addresses},bots:{classes,names,addresses},outbound}`.
The exact row shapes are in `signals-overview.types.ts`. Accounts are masked; a leaked secret's value is never stored, so it
cannot be returned.

## Blocks and AI analysis (ADR-282)

All under `/api/v1/admin/watchdog`, admin only.

| Method and path                    | Does                                                                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET response`                     | switch, limits, active count, helper state                                                                                                                |
| `GET response/blocks`              | `active` and `history`; each block has `enforcement` applied, waiting or refused, `canUnblock`, and `accountsBlockedUntil` (null when no account is held) |
| `POST response/settings`           | `{ "enabled": boolean }`                                                                                                                                  |
| `POST response/blocks/:id/unblock` | lifts the address and frees its accounts and devices; 503 `UNBLOCK_FAILED` with nothing changed when auth-service fails; 404 when nothing is left to undo |
| `GET ai`                           | settings, providers, throttle limits, recent analyses                                                                                                     |
| `POST ai/settings`                 | `{ enabled, provider, model }`; answers like `GET ai`                                                                                                     |
| `GET ai/analyses/:alertId`         | `{ enabled, analysis }`; `analysis` is null when there is none                                                                                            |

No route runs an analysis: `POST ai/analyses/:alertId` was removed and answers 404.

`GET ai`:

```json
{
  "settings": {
    "enabled": false,
    "provider": "GEMINI",
    "model": "gemini-3.1-flash-lite",
    "updatedAt": null,
    "updatedByUserId": null
  },
  "providers": ["OPENAI", "ANTHROPIC", "GEMINI"],
  "limits": { "callsLastHour": 0, "maxCallsPerHour": 30, "maxCallsPerMinute": 3 },
  "analyses": []
}
```

`providers` is shortened here; the full list is in ADR-290. Each analysis is
`{ alertId, status, verdict, failure, model, automatic, createdAt }`.

`POST ai/settings` refusals:

| Code                         | When                                                                     |
| ---------------------------- | ------------------------------------------------------------------------ |
| `400 INVALID_INPUT`          | unknown provider, or a model id with spaces, `..` or over 128 characters |
| `400 AI_MODEL_UNKNOWN`       | a new model that is not an exposed chat model of that provider           |
| `503 AI_CATALOG_UNAVAILABLE` | a new model, and connector-service cannot be asked                       |

The stored model is never checked again, and `enabled: false` always works (an unconfirmed new model is not stored).

Rules: [ADR-282](../13-adr/adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md),
[ADR-290](../13-adr/adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md).

## Row-level flagging switch (ADR-285)

Admin only, under `/api/v1/admin/watchdog`.

| Method and path              | Does                                                         |
| ---------------------------- | ------------------------------------------------------------ |
| `GET row-flagging`           | `{ "enabled", "updatedAt", "updatedByUserId" }`              |
| `POST row-flagging/settings` | `{ "enabled": boolean }`; the watcher applies it within 30 s |

Before anyone has saved it, the watcher follows `WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED`.

## The admin request limit (ADR-285)

Every admin route answers `429` with `Retry-After` past 120 requests a minute from one address without a valid token
(1200 a minute per signed-in user). Five forged tokens in 10 minutes refuse that address for an hour
(`TEMPORARILY_BANNED`) and raise `watchdog-admin-forged-token`. A request with a token we signed, expired or not, is
never counted as forged and never banned.

## Limits and safety

- `q` at most 200 characters (longer is a 400), control characters dropped. `pageSize` 1 to 100 (default 25). `page` 1 to 10000.
- Sort fields are whitelisted per endpoint. `severity`, `state`, `category`, `window`, `order` are enums. `domain`, `source`, `kind` are
  token-checked (letters, digits, `. _ : @ / + -`; the first character is a letter, a digit, `/` or `:`), at most 256
  characters a value. `domain` takes at most 20 comma-separated values; `source` and `kind` take exactly one.
  `from`/`to` must be ISO 8601 and `from` not after `to`.
- User text is never a regex: it is escaped (`escapeRegex`) and used as a case-insensitive literal substring (this covers prefix search).
  It is never passed to `$where`, `$function` or any operator position.
- Events search = for a single free-text term, a `$text` phase over the text index (quoted into one phrase; at most 1000 ids) OR the escaped
  substring match on `summary`, `source`, `rawEvidence.kind`. If the text phase fails the substring match still answers.
- One `$facet` aggregation per request, `maxTimeMS` 15 s (insights 20 s); items, facets and top lists are all bounded.

## Severity rules (one pure function)

`classifyEventSeverity` in `classify-severity.ts`, constants in `severity.constants.ts`. The class is derived, not stored; the aggregation
uses `buildSeverityClassExpression`, a copy of the same rule that the tests prove equal. First match wins:

| Class    | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| critical | source `watchdog-self-protection` (tamper); confirmed-threat whose `rawEvidence.kind` is an attack signature or auth/ssh compromise (`attack-signature`, `path-traversal`, `command-injection`, `credential-shaped`, `log-tamper-multi-signal`, `auth-failure-burst-then-success`, `unexpected-admin-access`, `unexpected-admin-db-access`, `risky-command-from-unexpected-client`, `auth-compromise-ssh-root`, `auth-compromise-ssh-user`, `auth-sudoers-edit`, `attack-served`, `probe-succeeded`, `credential-attack-succeeded`, `attack-signature+unexpected-admin-access`) |
| high     | any other confirmed-threat; kinds `tls-cert-expired`, `tls-cert-missing`, `container-oom`, `oom-killed`, `crash-loop`; disk kinds with `rawEvidence.usedPercent` >= 95                                                                                                                                                                                                                                                                                                                                                                                                          |
| medium   | disk kinds >= 85; `fail2ban-ban` whose `rawEvidence.jail` contains `recidive`; `log-input-lost`; any other `suspicious` event                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| low      | everything else: info, `fail2ban-ban`/`fail2ban-unban`, `suspicious` of a weak single line (`nginx-access`, `nginx-error`, `connection-attempt`, `out-of-order-timestamp`) or a quiet gap (`monitoring-gap`, `config-source-unavailable`)                                                                                                                                                                                                                                                                                                                                       |

One more low rule comes before "any other `suspicious` event": a `suspicious` `attack-signature` whose `rawEvidence.outcome` is
`refused-at-edge`, `rate-limited`, `refused`, `not-found` or `redirected` is low.

Disk kinds are `disk-usage` and `disk-full`; fail2ban events must carry kind `fail2ban-ban` or `fail2ban-unban` and `rawEvidence.jail`.

Heartbeat rows (`classifyHeartbeatSeverity`): silenced is critical; idle with a real reason (anything but `starting`, `feed-not-wired`,
`source-not-configured`) is medium; quiet idle and active are low.

`intervalSeconds` is the smoothed (weight 0.3) gap between a watcher's heartbeats, null before its second heartbeat.

## Heartbeat history

Collection `watchdog_heartbeat_history`: `{ _id, at: Date, domain, state, reason, message, severity, trigger: 'change' | 'sample' }`.
`HeartbeatHistoryRecorder` ticks every 15 s (started by `startWatchdogHttpServer`), compares the watcher snapshot with the last one and
writes a row on every state or reason change (first sight included) and one row per domain every 5 minutes. A failed write is logged and
dropped, never thrown.

## Actions source

`watchdog_actions` rows written by the fail2ban recorder or the host collector set `actionSource` to `fail2ban` or `host`; every other row
reads as `auto-action`. `target` is the row's `target` (for example the IP), null when empty.

## Indexes (created once per process by `ensureExplorerIndexes`)

`watchdog_events`: `{detectedAt:-1}`, `{domain:1,detectedAt:-1}`, `{source:1,detectedAt:-1}`, `{rawEvidence.kind:1,detectedAt:-1}`, `{id:1}`,
text index `watchdog_events_text` on `summary`, `source`, `rawEvidence.kind` (`default_language: none`).
`watchdog_actions`: `{decidedAt:-1}`.
`watchdog_heartbeat_history`: `{at:1}` TTL `watchdog_heartbeat_history_ttl` with `expireAfterSeconds = WATCHDOG_RETENTION_DAYS * 86400`
(changed in place with `collMod` if the setting moves), `{domain:1,at:-1}`, `{state:1,at:-1}`, `{severity:1,at:-1}`.

## Campaigns

Alerts in list, search and detail may carry:

```
campaign?: { family, requests, paths: string[] (max 20), sources: string[] (max 20), sourceCount, startedAt, lastAt, noise }
```

Only a `suspicious` request that got no content is grouped (`src/campaign/campaign.ts`). `alerts/search` takes
`noise=exclude|only|all`. The default, `exclude`, hides grouped scans that were all refused at the edge; the "Refused at
edge" view asks for `only`. Nothing is auto-closed. Detector evidence, and the alert detail's `evidence`, may carry
`probeFamily?: { id, name, cves: string[] }`.

Event kinds added with this: `path-sweep`, `method-anomaly`, `slow-scan`, `large-response-after-attack` (verdict
attack), `success-after-attack` (incident), `self-probe` (activity), `login-failure-flood` (attack, medium). A failed
self-test is a `monitoring-gap`.

## Triage

Code: `src/triage/`.

| Method and path                | Body                                                               | Answer                                          |
| ------------------------------ | ------------------------------------------------------------------ | ----------------------------------------------- |
| `GET alerts/:id/triage`        |                                                                    | `{ notes, snoozedUntil, resolution }`           |
| `POST alerts/:id/notes`        | `{ text }` (1 to 1000 characters)                                  | `{ notes: [{ id, text, authorId, at }] }`       |
| `POST alerts/:id/snooze`       | `{ minutes }` (whole number, 15 to 10080)                          | `{ snoozedUntil }`                              |
| `POST alerts/:id/resolve`      | `{ resolution: "false-positive" or "handled", reason }` (1 to 500) | `{ resolution, reason, at }`                    |
| `POST alerts-bulk-ack`         | `{ ids }` (1 to 200 alert ids, duplicates dropped)                 | `{ acknowledged }` (open alerts changed)        |
| `GET suppressions`             |                                                                    | `{ items: Suppression[] }` (newest 500)         |
| `POST suppressions`            | `{ kind, source?, pathPrefix?, reason, days }` (days 1 to 90)      | `Suppression`                                   |
| `POST suppressions/:id/revoke` |                                                                    | `Suppression` (revoking twice is not an error)  |
| `GET false-positives`          |                                                                    | `{ items: [{ kind, pattern, count, lastAt }] }` |

- `resolution` in the triage answer is null or `{ resolution, reason, at, authorId }`. `snoozedUntil` is null once the
  snooze has run out. The newest 100 notes per alert are kept.
- Snooze and resolve stop the reminder message. A snooze also keeps the alert out of the digest until it ends, unless
  newer activity was served, failed or has an unknown outcome. Neither acknowledges the alert.
- The alert list does not say that an alert is snoozed; only this triage answer does.
- `Suppression` is `{ id, kind, source, pathPrefix, reason, authorId, createdAt, expiresAt, revokedAt, hits }`.
- A suppression's `kind` must match `^[a-z0-9][a-z0-9+_-]{0,99}$` (lowercase; `+` joins kinds).
  `source` and `pathPrefix` are at most 200 characters; `pathPrefix` starts with `/`. The tamper source cannot be
  suppressed. At most 200 rules can be active.
- A suppression can never hide a `served`, `server-error`, `unknown` or unrecognised outcome, or a tamper signal. A
  covered alert is stored without sending email or webhook. Rules are cached for 15 s; if they cannot be read, nothing
  is suppressed.
- Ids are UUIDs. A body is a JSON object with only the listed fields, at most 16 KB. Notes and reasons are redacted
  before storage. Every change is written to `watchdog_triage_audit`.

Errors: 400 `VALIDATION_ERROR` or `INVALID_JSON`, 404 `WATCHDOG_ALERT_NOT_FOUND` or `WATCHDOG_SUPPRESSION_NOT_FOUND`,
409 `WATCHDOG_SUPPRESSION_LIMIT`, 413 `PAYLOAD_TOO_LARGE`.

## Dashboard

`GET dashboard?window=24h|7d|30d` (default `24h`). Code: `src/dashboard/`.

```
{ window,
  funnel: { attackRequests, refusedAtEdge, reachedApp, served },
  topAttackers: [{ source, requests, outcomes, banned, lastSeenAt }],          // max 10
  families: { names, timeline: [{ bucketStart, counts }] },                     // 8 names, then "other"
  hourOfDay: number[],                                                          // 24 entries, UTC
  needsAttention: [{ id, kind, source, outcome, explanation, lastSeenAt }],     // max 20
  timeToAcknowledge: { medianMinutes, count },
  selfTest: { lastOkAt, lastFailedAt, logToAlertSeconds } }
```

- An attack request is an event with `rawEvidence.outcome`, except kind `self-probe`. `reachedApp` is all of them minus
  `refused-at-edge` and `rate-limited`.
- `needsAttention` is the 20 most recently seen unacknowledged alerts with a served, server-error or unknown outcome, a
  tamper signal or a monitoring gap. It ignores `window`. A resolved alert is hidden until it is seen again. A snoozed
  alert is hidden until the snooze ends, unless it is seen again with a served, server-error or unknown outcome.
- `banned`: the address's latest fail2ban record is a ban.
- `timeToAcknowledge` covers alerts a person acknowledged inside the window (newest 5000).
- `logToAlertSeconds` is null until a self-test has run since the last restart.

## Address profile

`GET addresses/:ip` (IPv4 or IPv6, else 400 `INVALID_ADDRESS`). Code: `src/ip-intel/`.

```
{ address, databaseAvailable,
  location: null | { country, asn, organisation },
  tags,                       // cloud-provider, known-scanner, tor-exit, previously-banned
  firstSeenAt, lastSeenAt, events,
  alertsByKind: [{ value, count }], outcomes: [{ value, count }], bans: [{ at, jail }],
  recent: [{ id, detectedAt, kind, summary, outcome }] }                        // max 20
```

Counts stop at 10000, bans at 20. Location comes only from an
[offline database file](../08-runtime-devops/watchdog-address-database.md). No address is ever sent to an outside
service.
