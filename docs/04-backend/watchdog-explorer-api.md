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

`events` parameters: `q`, `severity` (csv of low, medium, high, critical), `domain` (csv), `source`, `kind`, `category` (`threat` or
`monitoring-gap`), `from`, `to` (ISO 8601), `sort` (`detectedAt` or `severity`), `order` (`desc` default, `asc`), `page`, `pageSize`.
Answer: `{ items:[{id,detectedAt,domain,source,kind,severity,rawSeverity,summary,evidence}], total, page, pageSize, totalPages, facets:{severity,domain,source,kind} }`.
Facets are `[{value,count}]`, top 20 each; the severity facet ignores the severity filter so the counts stay usable as a filter list.

`heartbeats/history` parameters: `q`, `domain`, `state` (active, idle, silenced), `severity`, `from`, `to`, `sort` (`at`, `domain`, `severity`),
`order`, `page`, `pageSize`. Items: `{id,at,domain,state,reason,message,severity}`; facets: domain, state, severity.

`insights` answer: `{ window, totals:{events,bySeverity}, timeline:[{bucketStart,count,bySeverity}], topSources, topKinds, topDomains, anomalies:[{bucketStart,count,expected,score}] }`.
Buckets: 24h in 1 h, 7d in 6 h, 30d in 1 d, aligned to bucket boundaries; empty buckets are present with count 0. Anomalies: a bucket whose
count is above mean + 3 sigma over all buckets of the window (population standard deviation, plain z-score; `expected` is the mean, `score`
the z-score). A flat window has none.

## Limits and safety

- `q` at most 200 characters (longer is a 400), control characters dropped. `pageSize` 1 to 100 (default 25). `page` 1 to 10000.
- Sort fields are whitelisted per endpoint. `severity`, `state`, `category`, `window`, `order` are enums. `domain`, `source`, `kind` are
  token-checked (letters, digits, `. _ : @ -`), at most 20 values. `from`/`to` must be ISO 8601 and `from` not after `to`.
- User text is never a regex: it is escaped (`escapeRegex`) and used as a case-insensitive literal substring (this covers prefix search).
  It is never passed to `$where`, `$function` or any operator position.
- Search = a `$text` phase over the text index (the text is quoted into one phrase; at most 1000 ids) OR the escaped substring match on
  `summary`, `source`, `rawEvidence.kind`. If the text phase fails the substring match still answers.
- One `$facet` aggregation per request, `maxTimeMS` 15 s (insights 20 s); items, facets and top lists are all bounded.

## Severity rules (one pure function)

`classifyEventSeverity` in `classify-severity.ts`, constants in `severity.constants.ts`. The class is derived, not stored; the aggregation
uses `buildSeverityClassExpression`, a copy of the same rule that the tests prove equal. First match wins:

| Class    | Rule                                                                                                                                                                                                                                                                                                                                                                                |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| critical | source `watchdog-self-protection` (tamper); confirmed-threat whose `rawEvidence.kind` is an attack signature or auth/ssh compromise (`attack-signature`, `path-traversal`, `command-injection`, `credential-shaped`, `log-tamper-multi-signal`, `auth-failure-burst-then-success`, `unexpected-admin-access`, `unexpected-admin-db-access`, `risky-command-from-unexpected-client`) |
| high     | any other confirmed-threat; kinds `tls-cert-expired`, `tls-cert-missing`, `container-oom`, `oom-killed`, `crash-loop`; disk kinds with `rawEvidence.usedPercent` >= 95                                                                                                                                                                                                              |
| medium   | disk kinds >= 85; `fail2ban-ban` whose `rawEvidence.jail` contains `recidive`; `log-input-lost`; any other `suspicious` event                                                                                                                                                                                                                                                       |
| low      | everything else: info, `fail2ban-ban`/`fail2ban-unban`, `suspicious` of a weak single line (`nginx-access`, `nginx-error`, `connection-attempt`, `out-of-order-timestamp`) or a quiet gap (`monitoring-gap`, `config-source-unavailable`)                                                                                                                                           |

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
`watchdog_heartbeat_history`: `{at:1}` TTL `watchdog_heartbeat_history_ttl` with `expireAfterSeconds = WATCHDOG_RETENTION_DAYS * 86400`
(changed in place with `collMod` if the setting moves), `{domain:1,at:-1}`, `{state:1,at:-1}`, `{severity:1,at:-1}`.
