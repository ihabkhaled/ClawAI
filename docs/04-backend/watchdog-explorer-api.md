# Security watchdog explorer API

Backend of the watchdog explorer (events table, heartbeat history, insights). Code: `apps/claw-security-watchdog/src/explorer/`.
The search is **Mongo-powered**: MongoDB indexes plus aggregation. There is no Elasticsearch in this stack and none is added.

## Endpoints

All under `/api/admin/watchdog/`; nginx exposes them as `/api/v1/admin/watchdog/*` (exact-path regex in `infra/nginx/locations.conf`
and `nginx.distributed.conf.template`). Auth is the existing admin JWT plus the live session check (401 no/invalid token, 403 not an
admin). Authentication runs before parameter validation. A bad parameter answers 400 `{ code, message, errorCode }` (`errorCode` is kept
for the older routes' shape).

| Method and path                     | Purpose                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET events`                        | search, filter, sort, paginate, facets over `watchdog_events`                            |
| `GET heartbeats`                    | existing bare array; rows gain `severity` and `intervalSeconds`                          |
| `GET heartbeats/history`            | state/reason changes plus 5-minute samples                                               |
| `GET insights?window=24h\|7d\|30d`  | timeline buckets, top lists, anomalies                                                   |
| `GET actions`                       | existing; rows gain `source` (`auto-action`, `fail2ban`, `host`) and `target` (nullable) |
| `GET alerts`, `POST alerts/:id/ack` | unchanged                                                                                |
| `GET alerts/search`                 | search, filter, sort, paginate, facets over `watchdog_alerts`                            |
| `GET actions/search`                | the same over `watchdog_actions`                                                         |
| `GET export`                        | one dataset or the report as a file download                                             |

`events` parameters: `q`, `severity` (csv of low, medium, high, critical), `verdict` (csv), `domain` (csv), `source`, `kind`, `category` (`threat` or
`monitoring-gap`), `from`, `to` (ISO 8601), `sort` (`detectedAt` or `severity`), `order` (`desc` default, `asc`), `page`, `pageSize`.
Answer: `{ items:[{id,detectedAt,domain,source,kind,severity,rawSeverity,verdict,summary,evidence}], total, page, pageSize, totalPages, facets:{severity,domain,source,kind,verdict} }`.
Facets are `[{value,count}]`, top 20 each; the severity and verdict facets each ignore their own filter so the counts stay usable as a filter list.

`heartbeats/history` parameters: `q`, `domain`, `state` (active, idle, silenced), `severity`, `from`, `to`, `sort` (`at`, `domain`, `severity`),
`order`, `page`, `pageSize`. Items: `{id,at,domain,state,reason,message,severity}`; facets: domain, state, severity.

`insights` answer: `{ window, totals:{events,bySeverity}, timeline:[{bucketStart,count,bySeverity}], topSources, topKinds, topDomains, anomalies:[{bucketStart,count,expected,score}] }`.
Buckets: 24h in 1 h, 7d in 6 h, 30d in 1 d, aligned to bucket boundaries; empty buckets are present with count 0. Anomalies: a bucket whose
count is above mean + 3 sigma over all buckets of the window (population standard deviation, plain z-score; `expected` is the mean, `score`
the z-score). A flat window has none.

`alerts/search` parameters: `q`, `severity` (csv of high, low), `status` (csv of pending, emailed, digesting, digested, stored,
email-failed), `domain`, `verdict`, `acknowledged` (`false` default, `true`, `all`), `from`, `to` (on `createdAt`), `sort`
(`createdAt` default, `severity`, `lastSeenAt`), `order`, `page`, `pageSize`. Answer is the page shape with facets severity, domain,
status, verdict (each ignores its own filter). Items are the `GET alerts` summary plus `verdict` and `kind` (nullable). Kind and verdict
come from the alert's last event (`$lookup` on `lastEventId`); new alerts also store `kind`, which survives the event's retention.

`actions/search` parameters: `q`, `domain`, `outcome` (csv of SIMULATED, SUCCEEDED, FAILED), `from`, `to` (on the decision time),
`order`, `page`, `pageSize`. Items are exactly the `GET actions` items; facets domain and outcome.

## Search syntax (`q`)

Terms are separated by spaces and all must match. `"quoted phrase"` is one term. `field:value` (the value may be quoted) works for
`source`, `ip` (same as source), `kind`, `domain`, `severity`, `verdict`, `status`. A leading `-` negates a term or a field. At most 200
characters and 10 terms. `domain`, `severity`, `verdict`, `status` match the whole value; the others match a substring, ignoring case.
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

## Export

`GET export?dataset=events|alerts|actions|history|report&format=csv|json|md` plus the dataset's filters (`page` and `pageSize` are
ignored). The four datasets give csv or json; `report` gives json or md. Headers: `Content-Type`, `Content-Disposition: attachment;
filename="watchdog-<dataset>-<yyyymmdd-hhmm>.<ext>"` (UTC), `X-Watchdog-Export-Truncated`, `Cache-Control: no-store`,
`X-Content-Type-Options: nosniff`. At most 10000 rows (for the report, 10000 incidents and the top 50 attacks). The report covers
`from`..`to` (default the last 7 days): totals by verdict, severity, domain and kind (top 20 each), top sources, every incident with its
evidence, top attacks and the number of open alerts (all time).

- CSV quotes every cell (RFC 4180); a cell starting with `= + - @`, tab, CR or LF gets a leading `'`.
- Every exported string is redacted (`export-redact.ts`): values of token, code, key, secret, password and state parameters, auth
  headers, bearer/basic values, JWTs, passwords inside URLs and credential-named properties.
- The Markdown report puts every stored value inside a code span, so it cannot become a link, an image or HTML.
- Each export is logged with the admin id, dataset, format, redacted filters, row count and truncation.

## Limits and safety

- `q` at most 200 characters (longer is a 400), control characters dropped. `pageSize` 1 to 100 (default 25). `page` 1 to 10000.
- Sort fields are whitelisted per endpoint. `severity`, `state`, `category`, `window`, `order` are enums. `domain`, `source`, `kind` are
  token-checked (letters, digits, `. _ : @ -`), at most 20 values. `from`/`to` must be ISO 8601 and `from` not after `to`.
- User text is never a regex: it is escaped (`escapeRegex`) and used as a case-insensitive literal substring (this covers prefix search).
  It is never passed to `$where`, `$function` or any operator position.
- Events search = for a single free-text term, a `$text` phase over the text index (quoted into one phrase; at most 1000 ids) OR the escaped
  substring match on `summary`, `source`, `rawEvidence.kind`. If the text phase fails the substring match still answers.
- One `$facet` aggregation per request, `maxTimeMS` 15 s (insights 20 s); items, facets and top lists are all bounded.

## Severity rules (one pure function)

`classifyEventSeverity` in `classify-severity.ts`, constants in `severity.constants.ts`. The class is derived, not stored; the aggregation
uses `buildSeverityClassExpression`, a copy of the same rule that the tests prove equal. First match wins:

| Class    | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| critical | source `watchdog-self-protection` (tamper); confirmed-threat whose `rawEvidence.kind` is an attack signature or auth/ssh compromise (`attack-signature`, `path-traversal`, `command-injection`, `credential-shaped`, `log-tamper-multi-signal`, `auth-failure-burst-then-success`, `unexpected-admin-access`, `unexpected-admin-db-access`, `risky-command-from-unexpected-client`, `auth-compromise-ssh-root`, `auth-compromise-ssh-user`, `auth-sudoers-edit`, `probe-succeeded`, `credential-attack-succeeded`, `attack-signature+unexpected-admin-access`) |
| high     | any other confirmed-threat; kinds `tls-cert-expired`, `tls-cert-missing`, `container-oom`, `oom-killed`, `crash-loop`; disk kinds with `rawEvidence.usedPercent` >= 95                                                                                                                                                                                                                                                                                                                                                                                         |
| medium   | disk kinds >= 85; `fail2ban-ban` whose `rawEvidence.jail` contains `recidive`; `log-input-lost`; any other `suspicious` event                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| low      | everything else: info, `fail2ban-ban`/`fail2ban-unban`, `suspicious` of a weak single line (`nginx-access`, `nginx-error`, `connection-attempt`, `out-of-order-timestamp`) or a quiet gap (`monitoring-gap`, `config-source-unavailable`)                                                                                                                                                                                                                                                                                                                      |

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
