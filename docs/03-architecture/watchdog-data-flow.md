# Security Watchdog data flow

**What this is for:** how one fact travels from a log line to an email and a dashboard row, and where it is stored on the way.

**Who reads it:** a developer changing the watchdog, and an operator asking "why did I (not) get this alert?".

Fields are in the [data dictionary](../06-data/watchdog-data-dictionary.md). Settings are in the [tuning guide](../08-runtime-devops/watchdog-tuning-guide.md). Event kinds are in the [detector catalog](../04-backend/watchdog-detector-catalog.md).

## The picture

```mermaid
flowchart TD
    subgraph Inputs
        AL[nginx access log]
        OL[nginx error log, app logs, OS auth log]
        HC[host collector JSON files]
        DB[(Postgres, Redis, Mongo: read-only users)]
        MF[MCP activity feed]
    end

    AL --> P[Parser]
    OL --> P
    P --> LD[Log detectors]
    HC --> W[Other watchers]
    DB --> W
    MF --> W

    LD --> BUS[emitWatchdogEvent]
    W --> BUS
    BUS --> EV[(watchdog_events)]

    EV -->|poll every 5 s| DIS[Alert dispatcher]
    DIS --> ALR[(watchdog_alerts)]
    ALR -->|high severity| MAIL[Immediate email]
    ALR -->|low severity| DIG[Digest, daily]
    MAIL --> HOOK[Webhook, if set]
    DIG --> HOOK
    ST[Self-test request through nginx] --> AL

    EV --> API[Dashboard API]
    ALR --> API
    HB[Watcher heartbeats] --> HBH[(watchdog_heartbeat_history)]
    HBH --> API
    API --> UI[Admin dashboard]

    F2B[fail2ban events file] --> W
    W --> ACT[(watchdog_actions)]
    ACT --> API

    EV --> RET[Retention job, daily]
    ACT --> RET
    RET --> ARCH[Gzip archive, then delete]
```

## Step by step

### 1. A log line is read

The log watcher tails the configured files. It parses each line by the kind of file: nginx access, nginx error, app (JSON lines) or OS auth.

An access line gives: address, time, method, path, status, bytes sent, referer, user agent and the crawler fields. Newer lines also give the request id, timing, upstream, host and whether nginx's scanner rule matched. Old and new lines are both read.

An unreadable status does not drop the line. It becomes outcome `unknown`. So does a 499 (the client hung up) that may have reached a service. A line that cannot be parsed at all is counted and reported as a `monitoring-gap`, at most once per file per hour.

The watchdog's own self-test request is recorded as an `info` event (`self-probe`) and is fed to no detector.

### 2. Detectors look at it

Access lines go to the attack-signature, admin-route, probe-succeeded, credential-attack and login-flood detectors, and to the behaviour detectors (path sweep, slow scan, odd method, success or large response after an attack). Auth lines go to the auth-failure and host-auth detectors. Error lines feed the error-rate detector. A gap or a shrinking file feeds the log-tamper detector; when one file is both the access and the error log, only the access reader checks its timeline.

If the signature detector and the admin-route detector both fire on one request, one combined event is published.

Every HTTP finding keeps the request facts and an **outcome**: what the server answered (`refused-at-edge`, `rate-limited`, `refused`, `not-found`, `redirected`, `served`, `server-error`, `unknown`). Request text is redacted and length-capped before it is stored.

Some non-web findings carry an outcome too: failed-login and refused-call bursts say `refused`, and a login that worked
after them says `served`. The list is in [outcome coverage](../04-backend/watchdog-outcome-coverage.md).

The other watchers (network, container, nginx, host, fail2ban, MCP, the databases, certificates) do not read this pipeline. They poll their own inputs. Host facts come only from files written by the host collector. The container has no docker socket.

### 3. An event is emitted

Every finding becomes one `WatchdogEvent` through `emitWatchdogEvent` (`src/shared/event-bus.ts`). The call never blocks and never throws. The event waits in an in-memory queue and is written to `watchdog_events`, up to 500 per write. A failed write is retried every 2 seconds. A restart while Mongo is down loses the queued events.

The queue holds at most 10000 events, plus room for 1000 more confirmed threats. Past that, new events are dropped and counted, and one `monitoring-gap` event (source `watchdog-event-queue`, `rawEvidence.dropped`) reports it.

Every event carries `rawEvidence.kind`.

### 4. Events become alerts

`WatchdogEventsPoller` reads `suspicious` and `confirmed-threat` events. `info` events never alert. It polls every 5 seconds and saves its position after every batch (`watchdog_poller_state`), so a restart continues from one minute before where it stopped. Only a first run reads the whole backlog newer than the retention horizon, and nothing else waits for it. It reads in the order events were saved (`_id`), not by `detectedAt`: some watchers stamp the source log's time, so a new event can carry an older time.

Identical events fold into one alert. "Identical" means:

- for a request: same domain, source, kind, outcome class, method and path (a confirmed threat is kept apart from a suspicious one);
- for everything else: same domain, source and summary text.

Outcome classes are `no-content`, `served`, `server-error` and `unknown`. So a served request never hides inside the alert of a refused one.

Each fold raises `occurrenceCount` and `outcomeCounts`. A restart does not count an event twice.

**Campaigns.** A `suspicious` request that got no content is grouped into an attack run instead: same family, with no quiet gap longer than 10 minutes. A known probe family joins across addresses and paths; otherwise the address or the path must match. The alert then reads like "Path-traversal scan from 192.0.2.10: 4 requests in 8 seconds, all refused at the edge. Nothing was served." A run that was refused entirely at the edge is marked `noise`. Served, server-error, unknown and confirmed requests are never grouped.

### 5. Email and webhook

Every message goes to email and to the webhook, whichever are configured. Angle brackets in webhook text are replaced.

| Event severity     | Alert severity | What happens                    |
| ------------------ | -------------- | ------------------------------- |
| `confirmed-threat` | `high`         | One email at once               |
| `suspicious`       | `low`          | Waits for the digest (daily)    |
| `info`             | no alert       | Visible in the events view only |

A repeat does not email again. A repeat that reopens an **acknowledged** alert can.

At most 20 immediate messages go out per hour. High alerts over that limit are listed in one summary message, at most one an hour, and all of them are on the dashboard. The count is kept in memory, so a restart starts it again.

A high alert still `pending` (saving failed, or the service stopped before sending) is picked up within a minute. It is claimed before it is sent, so it is never sent twice.

The digest waits during quiet hours, if set. A served request waiting in it sends it within 5 minutes anyway, at most once an hour. Its subject then starts `ATTACK SERVED` and says how many; its totals cover the time since the last digest. A high alert still unacknowledged after 60 minutes gets one reminder, unless snoozed or resolved; a resolution covers only what was seen before it. A snoozed alert also stays out of the digest until the snooze ends, unless something newer was served, failed or has an unknown outcome. A weekly report goes out every 7 days. The messages and the dashboard count requests, not detector hits: one request that raised two detectors counts once (`src/outcome/one-per-request.ts`).

No immediate message goes out for a monitoring gap, or for backlog last seen more than 6 hours ago. Those alerts are marked `stored`. If neither channel is configured, the status is also `stored`. A message that fails on every channel (immediate alert, reminder, digest, over-budget summary, weekly report) is kept in `watchdog_send_outbox` and retried after 1, 5, 15, 60 and 240 minutes, then given up. It is removed before each retry, so a delivered message is never sent again. Until then an immediate alert is `email-failed` (`emailed` once a retry succeeds) and a digest or summary batch is `digesting` (`digested` on success, `stored` when given up).

When the self-test fails 3 times in a row, one message goes out at once; the next one only after the failures have stopped and started again.

### 6. Closing

Only an admin closes a threat alert. An admin can add notes, snooze, resolve (false positive or handled) and acknowledge in bulk.

An admin can also write a suppression rule. It can never cover a served, server-error or unknown outcome, or a tamper signal. The alert pipeline checks the rules when an alert is created or reopened (`suppressesEvent` in `src/triage/suppression.ts`). A covered alert is saved as `stored`: it is on the dashboard, and no email, webhook or digest mentions it. If the rules cannot be read, nothing is suppressed. If a suppressed address starts a campaign and an address no rule covers joins it, the alert goes back to `pending`.

A sweeper (at start, then every 10 minutes) closes `monitoring-gap` alerts not seen for 6 hours.

### 7. Dashboard

The admin API reads `watchdog_events`, `watchdog_alerts`, `watchdog_actions` and `watchdog_heartbeat_history`. It also builds a summary page (`src/dashboard`) and an address profile (`src/ip-intel`, from offline files only). nginx routes only the listed `/api/admin/watchdog/*` paths, so a new route works only once it is added to the server and to both nginx configs. The service checks the admin token and the live session, and refuses if it cannot check. See the [explorer API](../04-backend/watchdog-explorer-api.md).

## Records of actions

The watchdog bans nothing. fail2ban on the host bans. The fail2ban watcher reads its events file and writes an event plus a row in `watchdog_actions` (`actionSource: 'fail2ban'`).

## The AI pipeline

`src/ai-analysis` and `src/auto-action` exist in the code, but `src/main.ts` does not start them. No AI verdict is produced today, and no automatic action runs. The alerting module still watches `watchdog_findings` for verdicts, so wiring the pipeline later needs no change there.

## Hash chain

`watchdog_log_chain` is a tamper-evident chain of the stored events ([ADR-285](../13-adr/adr-285-watchdog-guards-itself-and-publishes-only-ok-or-not-ok.md)).

1. After the event queue stores a batch in `watchdog_events`, one chain entry per event is appended: id, domain, severity,
   time and a SHA-256 of the event. Each entry hashes its content and the previous entry's hash.
2. `watchdog_log_chain_marks` remembers where the chain starts and how far it got, so cutting entries off the end, or
   emptying the collection, is noticed.
3. Once a minute the service checks the next slice (at most 5000 entries) and that every expected watcher still reports.
   A failure raises `log-chain-broken` or `watchers-silenced`. Above about 200,000 entries the oldest are pruned, never
   while the chain fails to verify.

What it does not prove: someone who can write to this database and rewrites both the chain and the marks is not detected.
fail2ban action rows in `watchdog_actions` are not chained (the event each ban raises is).

The same verdict is served at `GET /health/heartbeat` (every detail, internal) and as ok or not ok at
`/api/v1/watchdog-check` (public, [runbook section 5](../11-runbooks/runbook-security-watchdog-setup.md#5-the-outside-check-on-the-watchdog-itself)).

## Retention

A job runs at start and then daily. For records older than 90 days (`WATCHDOG_RETENTION_DAYS`) in the collections below, it writes a gzip JSON-lines file under `WATCHDOG_OFFSITE_ARCHIVE_PATH`, and deletes the batch only after that write succeeds.

| Data                         | How it expires                                                        |
| ---------------------------- | --------------------------------------------------------------------- |
| `watchdog_events`            | Archived, then deleted after 90 days                                  |
| `watchdog_actions`           | Same                                                                  |
| `watchdog_findings`          | Same, for rows with a `detectedAt` date. Baselines have none and stay |
| `watchdog_heartbeat_history` | Mongo TTL index, 90 days, no archive                                  |
| `watchdog_alerts`            | Same, 90 days after it was last seen, acknowledged or not             |
| `watchdog_alert_triage`      | Same, 90 days after its latest note, snooze end or resolution         |
| `watchdog_triage_audit`      | Same, 90 days after the change                                        |

`detectedAt` is stored as text on events and as a date elsewhere; the retention query matches both.

The default archive path is on the same host. It is an offsite copy only if someone syncs that folder elsewhere; on
production that is the nightly [backup](../11-runbooks/runbook-backups.md), once installed.

## What the watchdog cannot see

- Request bodies. nginx does not log them.
- Anything not in a configured log, snapshot or feed.
- A source that was never readable is reported as an idle watcher, not as an alert. A source that was readable and stops being readable raises `log-input-lost`.
