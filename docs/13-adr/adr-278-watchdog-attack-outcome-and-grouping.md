# ADR-278: Every web attack says what the server answered, and one attack run reads as one alert

- Status: Accepted (2026-12-10, owner brief and answers). Amends
  [ADR-277](adr-277-watchdog-verdicts-search-export-and-quieter-detectors.md).
- Rules: [rule 65](../../rules/65-akinator-runs-on-every-change.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 63](../../rules/63-docs-move-with-code.md).

What this is for: why the watchdog records an outcome, how it grades it, and how alerts are grouped. Read it if you change a
detector, the severity rules or alert grouping.

## Context

On 2026-12-10 the watchdog raised several `Low` alerts for requests such as `GET /@fs/etc/passwd`. An alert did not say whether the
server had refused the request or answered it with the file. The access-log parser had the status and the byte count, and the
attack detector dropped both. A traversal that worked would also have been `Low`. One scanner run showed up as several unrelated
rows.

## Decision

### 1. An outcome on every HTTP attack

Code: `apps/claw-security-watchdog/src/outcome/`. The outcome is stored on the event as `rawEvidence.outcome`. It is inferred from
the access-log line. The first matching rule wins.

| Outcome           | Rule                                                                       | Label               |
| ----------------- | -------------------------------------------------------------------------- | ------------------- |
| `unknown`         | status is not a whole number from 200 to 599 (unreadable status)           | Unknown             |
| `served`          | 200 to 299                                                                 | Served              |
| `redirected`      | 300 to 399                                                                 | Redirected          |
| `server-error`    | 500 to 599                                                                 | Server error        |
| `rate-limited`    | 429                                                                        | Rate-limited        |
| `refused-at-edge` | 444                                                                        | Refused at the edge |
| `unknown`         | 499 (the client hung up), unless the line proves no service was asked      | Unknown             |
| `refused-at-edge` | 403 with the log's `verdict=fake`                                          | Refused at the edge |
| `refused-at-edge` | 404 and nginx's scanner-probe rule matched                                 | Refused at the edge |
| `refused-at-edge` | new log format only: any other 4xx with no upstream (nginx answered alone) | Refused at the edge |
| `not-found`       | any other 404                                                              | Not found           |
| `refused`         | any other 4xx                                                              | Refused             |

On an old-format line there are no upstream fields, so the scanner-probe match is made from the path.

- The scanner-probe rules are a copy of nginx's `$claw_scanner_probe` map (`scanner-probe.constants.ts`). A test reads
  `infra/nginx/nginx.conf` and fails when the two differ. Change nginx first.
- A line with an unreadable status or size is no longer dropped by the parser. It is reported as `unknown`.
- The stored request text (method, path, referer, user agent, raw line) is redacted and length-capped (`http-evidence.ts`).

### 2. `unknown` is never safe

`unknown` is not in `NO_CONTENT_OUTCOMES`. It is never graded low and can never be suppressed or grouped as noise.

### 3. `redirected` is graded low

A 3xx returned no content. The target is not known from the log, and a follow-up request is logged on its own and graded on its own.

### 4. Escalation: `attack-served`

`attack-served` is a new kind: `confirmed-threat`, verdict `incident`, severity class `critical`, one immediate email whose subject
says `ATTACK SERVED`. It needs both:

- outcome `served`, and
- a path-traversal match or system file in the **path**, or a file-like query parameter (`path=`, `file=`, `url=`, ...) whose
  value is a server path. (Amended 2026-12-10: a system file anywhere in the query made a search for `/etc/passwd` a critical
  incident.)

Not escalated, on purpose:

- A `../` that is only in the query, with no system file. A search box answers 200 for the text `../docs`, so a 200 proves nothing.
- A match only in the referer or the user agent. The server does not open those as files.

Other grading:

| Case                                                           | Stored severity    | Severity class |
| -------------------------------------------------------------- | ------------------ | -------------- |
| attack text, no content returned, any number of families       | `suspicious`       | low            |
| one family, `served` (for example SQLi or XSS on an app route) | `suspicious`       | medium         |
| one family, `server-error` or `unknown`                        | `suspicious`       | medium         |
| two or more families, `served`, `server-error` or `unknown`    | `confirmed-threat` | critical       |
| traversal or system file, `served`                             | `confirmed-threat` | critical       |

The medium "needs review" grade for a served SQLi or XSS request is the owner's choice: a 200 there is not proof of compromise.
A refused attack that also trips the admin-route detector on the same request is a joined `a+b` event, `suspicious`: it got
nothing back (amended 2026-12-10).

### 5. The outcome class is part of the alert key

An alert about a request is keyed on domain, source, kind, **outcome class**, method and path. The classes are `no-content`,
`served`, `server-error` and `unknown`. A `confirmed-threat` is also keyed apart from a `suspicious` one.

- The same request judged worse (a second attack in a header) opens its own alert, so it still emails.

- A served request can never fold into the alert of a refused one and hide behind its old, low grade.
- The status and byte count are not in the key, so they do not split one thing into many alerts.
- The alert keeps the last `outcome` and a count per outcome (`outcomeCounts`).

Events that are not about a request are still keyed on domain, source and summary.

### 6. Campaigns and background noise

Owner approved on 2026-12-10: scans refused at the edge stop being individual alerts.

- Only a `suspicious` request that got no content is grouped. Served, server-error, unknown and every `confirmed-threat` keep an
  alert of their own.
- Events of one family that share an address, a path or a probe family join one campaign, so one path tried from many addresses is
  one campaign. A campaign stays open while it has not been quiet longer than the window
  (`WATCHDOG_CAMPAIGN_WINDOW_MINUTES`, default 10, 1 to 1440).
- A campaign carries the family, the request count, up to 20 paths, the addresses (20 shown, at most 1000 per campaign), the time
  span and a `noise` flag. Its text reads like "Path-traversal scan from <address>: 4 requests in 8 seconds, all refused at the
  edge. Nothing was served."
- Known probe sets are named, with public CVE ids where they exist (`evidence.probeFamily`).
- A campaign is noise only while every request in it was refused at the edge. Noise is left out of the main alert list by default
  and shown in the "Refused at edge" view.
- **Nothing is auto-closed.** Grouping changes how threats are shown, not whether they are kept.

### 7. Guidance text is one English catalog on the server

`src/catalog/` has one entry per detector kind: title, meaning, false positives, what to check, when to act. The alert detail, the
alert email and the generated [detector catalog](../04-backend/watchdog-detector-catalog.md) all read it. It is sent in English,
like the operator emails; the dashboard does not translate it. One source keeps the three from disagreeing.

### 8. Triage, notifications and checks around it

- **Triage** (`src/triage/`): notes, snooze, resolve, bulk acknowledge and expiring suppression rules (1 to 90 days). A
  rule can never hide a served, server-error or unknown outcome, or a tamper signal. Unreadable rules suppress nothing.
- **Webhook** (`WATCHDOG_WEBHOOK_URL`, off when unset): https to a public address only, no redirects, signed with
  HMAC-SHA256 when `WATCHDOG_WEBHOOK_SECRET` is set. Angle brackets in its text are replaced, so attacker text cannot
  become markup or a mention in the receiving chat. One reminder for an unread high alert; quiet hours hold only the
  digest and the weekly report.
- **Self-test** (`src/self-test/`): a marked request through nginx must be refused and must be seen in the log, else a
  `monitoring-gap`. On by default in the production compose file, off in development.
- **Address profile** (`src/ip-intel/`): location from offline files only. No address is sent to anyone.

### 9. Not done

- **The AI layer stays off.** The pipeline code exists, and nothing starts it.
- **Tripwires (decoy paths and credentials) are not built.**
- The watchdog still bans nothing. `WATCHDOG_AUTO_ACTION_ENABLED` stays off.

## Consequences

- An alert answers "did it work" without opening the server log.
- The outcome is an inference from status and path. A site that answers 200 with its normal page for any address would be reported
  as served. That is the safe direction.
- The edge rules now live in two files. The parity test is what keeps them equal.
- Request bodies are not logged, so an attack in a POST body is invisible to this watcher.
- Production writes access and error lines to one file. Only the access reader checks that file's timeline for
  tampering; the two readers do not move together and would look like time going backwards.
- Web findings have an outcome. So do failed-login and refused-call bursts (`refused`) and a login that worked after
  them (`served`). Other events have none: [outcome coverage](../04-backend/watchdog-outcome-coverage.md).
- The alert key changed for request alerts, so a request seen before the change opens one new alert when it comes back.

## Update 2026-12-28: the badge says whether the attack worked

The owner asked because `Served` did not say whether an attack worked.

- Every attack badge now starts with one of three results: **Attack succeeded**, **Attack failed** or **Cannot prove**.
- Attack succeeded: the kind is a success kind (`attack-served`, `success-after-attack`, `probe-succeeded`,
  `credential-attack-succeeded`, `auth-failure-burst-then-success`, `account-sign-in-after-failures`, `secret-leaked`,
  `egress-after-attack`, `internal-path-leak`).
- Attack failed: no content was returned (`refused-at-edge`, `rate-limited`, `refused`, `not-found`, `redirected`).
- Cannot prove: content was returned (`served`), the server answered with an error (`server-error`), or the answer is
  `unknown`.
- The label `Served` is now `Answered with content`.

Nothing in sections 1 to 6 changes: the outcomes, the grading, the alert key and the grouping stay as they are. The result is
worked out in the frontend from the kind and the outcome, so nothing new is stored. Request bodies are still not logged, and
backend emails and exports still use the old words. Details:
[2026-12-28 change](../changes/2026-12-28-watchdog-attack-result.md).
