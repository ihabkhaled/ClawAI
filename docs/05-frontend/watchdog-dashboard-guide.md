# Watchdog dashboard guide

**What this is for:** what each number, chart and pill on the watchdog pages means, and what to do about it.

**Who reads it:** the operator looking at `/admin/security/watchdog`.

Words are defined in the [glossary](../04-backend/watchdog-glossary.md). Technical shape of the pages:
[watchdog UI](watchdog-explorer-ui.md).

## The pages

| Tab          | Address (under `/admin/security/watchdog`) | Use it to                                                       |
| ------------ | ------------------------------------------ | --------------------------------------------------------------- |
| Overview     | (the root)                                 | see at a glance whether every watcher is watching               |
| Dashboard    | `/dashboard`                               | see what needs you, then how the attacks went                   |
| Alerts       | `/alerts`                                  | read, triage and acknowledge alerts                             |
| Events       | `/events`                                  | search every single thing a watcher saw                         |
| Heartbeats   | `/heartbeats`                              | check that each watcher still receives input, now and over time |
| Insights     | `/insights`                                | see event volume and unusual spikes                             |
| Actions      | `/actions`                                 | see what fail2ban banned                                        |
| Suppressions | `/suppressions`                            | quiet alerts you already know about, and review false alarms    |
| (no tab)     | `/addresses/<ip>`                          | everything known about one address                              |

## The Dashboard page

Pick **24 hours**, **7 days** or **30 days** at the top. The page refreshes every minute. If a load fails you see an
error, never old or empty numbers.

An **attack request** here is an event that has an outcome. That is mostly web requests. A few other findings count too,
as one each: a burst of failed ssh or database logins, a burst of refused MCP tool calls, and a successful login after
an attack ([which ones](../04-backend/watchdog-outcome-coverage.md)). The watchdog's own self-test is never counted.
**How far attacks got** and **Top attackers** count web requests only, so ssh, database and MCP findings are not in them.

### Needs attention

Open alerts that a person must look at: anything served, ended in a server error or with an unknown outcome, any tamper
signal, and any monitoring gap. At most 20, newest first. The time buttons do **not** apply: an unread served request
stays here however old it is.

| What you see                            | What to do                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| An item with **Served**                 | Open it on the Alerts page. Follow the [triage runbook](../11-runbooks/runbook-watchdog-alert-triage.md) now |
| **Server error** or **Unknown outcome** | Same runbook, branch C or D                                                                                  |
| A tamper signal                         | Someone or something changed or silenced monitoring. Check the host before trusting any other number         |
| A monitoring gap                        | The watchdog cannot see something. Fix the input; the Heartbeats page says which                             |
| "No open alert needs you right now"     | Good only if every watcher was running. Follow the **Check watcher status** link                             |

An item leaves the list when the alert is acknowledged or marked "handled" or "false positive". It comes back if the
alert is seen again after that. A snoozed alert leaves the list until the snooze ends, or earlier if new activity is
served, ends in a server error or has an unknown outcome. If the triage records cannot be read, every open alert is
shown.

### How far attacks got

Four bars. Each shows a count and its share of all attack requests.

| Bar                     | Counts                                                         | What to do                                                            |
| ----------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------- |
| Attack requests         | every attack request in the period                             | Nothing by itself. The internet is scanned all day                    |
| Refused at the edge     | nginx said no by policy; no service saw it                     | Nothing                                                               |
| Reached the application | all requests that were not refused at the edge or rate-limited | A growing share means new probes that the edge rules do not cover yet |
| Served                  | content was returned                                           | Should be 0 or explained. Open each one                               |

### Top attackers

The 10 addresses with the most attack requests, what they got (one pill and count per answer), whether they are banned
and when they were last seen. Click an address to open its profile.

- **Banned**: the latest fail2ban record for this address is a ban.
- **Not banned**: no ban is recorded, so it may still be able to send requests. If it was **Served** anything, treat it
  as an incident. If it keeps coming back, ban it by hand:
  `sudo fail2ban-client set claw-nginx-scan banip <ip>`.

### Attack families over time

One small bar chart per kind of attack, all on the same scale, so heights can be compared. The 8 busiest families are
named; the rest are **other**. A bar covers one hour (24 hours), six hours (7 days) or one day (30 days). The name is
the known probe set when one matched, else the attack type's readable name, else the detector kind.

What to do: a family that suddenly appears or grows is worth one search on the Events page. Check that nothing in it was
served.

### Hour of the day

24 cells, one per hour in **UTC**, with the number of attack requests. A darker cell means more. It is a picture of
habit, not a problem: use it to see whether a burst is unusual for that hour.

### Time to acknowledge

The typical (median) wait between an alert being created and a person acknowledging it, for alerts acknowledged in the
period. Alerts the system closed by itself are not counted. If it is long, check that alert email or the webhook really
arrives ([setup](../11-runbooks/runbook-security-watchdog-setup.md)).

### Watchdog self-test

The watchdog sends itself a harmless bad request through nginx and checks two things: nginx refused it, and the watchdog
saw it in the log. It runs a minute after start and then every hour.

| Badge         | Meaning                                            | What to do                                                                                                          |
| ------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Passed        | the newest result is a pass                        | Nothing. Check that "Last pass" is recent                                                                           |
| Failed        | a run failed and no later run passed               | Detection is not proven. See [self-test](../11-runbooks/runbook-security-watchdog-setup.md#6-turn-on-the-self-test) |
| No result yet | no run has been recorded (or the self-test is off) | Wait a few minutes after a deploy. If it stays, `WATCHDOG_SELF_TEST_URL` is not set or the log is not being read    |

"From log line to alert" is how long the last test took to be noticed. It reads "not measured" until a run after the
latest restart.

## The pills

### Outcome: what the server answered

| Pill                | Meaning                                               | Act? |
| ------------------- | ----------------------------------------------------- | ---- |
| Refused at the edge | nginx refused it by policy; nothing returned          | No   |
| Rate-limited        | the request limit refused it                          | No   |
| Refused             | nginx or the application said no                      | No   |
| Not found           | it reached routing and there was nothing there        | No   |
| Redirected          | sent somewhere else; a follow-up is logged on its own | No   |
| Served              | content was returned                                  | Yes  |
| Server error        | the request made something fail                       | Yes  |
| Unknown outcome     | unreadable status, or the client hung up; not safe    | Yes  |

No pill means no outcome was recorded. It does not mean safe.

Every outcome pill, and the question mark beside the Verdict column of the Events table, is a help link: it opens
**What the labels mean** at the bottom of the Dashboard page.

## The Alerts page

- **Main list** and **Refused at edge** are two views. Scans that were all refused at the edge are grouped and kept in
  the second one. Nothing is deleted or closed.
- A **grouped attack run** line shows the number of requests, how long it took, how many paths and addresses, and the
  probe family with its public CVE numbers when it matched one.
- Tick several alerts and press **Acknowledge selected** to close them together (up to 200).
- Open an alert for the request, what happened, the history, other activity of the address and what to do.

### Triage, inside an open alert

| Control                | What it does                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notes                  | Write what you checked. Secrets you paste are redacted before saving                                                                                |
| Snooze (1 h to 7 days) | Until then, stops the reminder, leaves it out of the digest and takes it off **Needs attention**. It does not close it                              |
| Mark as false positive | Records the reason and counts it in the false-positive report. Also stops the reminder and takes it off **Needs attention**. Acknowledge separately |
| Mark as handled        | Records the reason. Also stops the reminder and takes it off **Needs attention**. Acknowledge separately                                            |

## The switch on the Heartbeats page

**Flag access to sensitive database columns** (off by default). On: the watchdog raises an alert when a Postgres query
names a table or column such as `password`, `token` or `card`, at most once an hour for the same names. Only the names
are recorded, never the data. A change applies within a minute.

## The Suppressions page

A rule stops email and webhook messages for alerts you already know about. The alert is still on the dashboard.

1. Give the alert **kind** (required), and if you can a **source** or a **path prefix**. The narrower the better.
2. Write why. Set how long: 1 to 90 days. Every rule ends.
3. **Revoke** ends a rule early. **Matches** shows how often it covered an alert.

A rule can never hide an attack that was served, ended in a server error or has an unknown outcome, nor a tamper signal.

The **False positives** list below shows which kind and pattern are marked wrong most. A line that keeps growing is a
detector to tune ([tuning guide](../08-runtime-devops/watchdog-tuning-guide.md)).

## The address page

Opened from an alert, an event or the top attackers.

The **timeline** lists the address's requests, alerts, bans and flagged sign-ins, newest first; **Show older** loads
further back.

| Part                  | Meaning                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Labels                | Cloud provider, known scanner, Tor exit node, banned before. Hints only: none of them makes an address safe                                                        |
| Location and network  | Country, network number and owner, from a file on the server. If it says no database is installed, [install it](../08-runtime-devops/watchdog-address-database.md) |
| Activity              | First seen, last seen, number of events                                                                                                                            |
| Alerts by kind        | What it was caught doing                                                                                                                                           |
| What the requests got | Count per outcome. Any **Served** here deserves a look                                                                                                             |
| Bans, recent events   | When fail2ban banned it, and the last 20 things it did                                                                                                             |

## Admin watchdog: the caught query

The alert detail shows a "Caught database query" section (database, matched patterns, statement as plain text) when the API returns `query`; other alerts show nothing new.

## Admin watchdog: the source timeline

The alert detail lists everything the watchdog saw from the alert's source, oldest first, as plain text.

## Our own work (2026-12-29)

An alert whose events were all covered by a signed pass of ours shows an "our work" badge in the list and the
detail view. It is stored like any other alert but sends no message and blocks nothing
([ADR-332](../13-adr/adr-332-our-own-work-is-named-by-a-signed-short-lived-pass.md)).

## Saved log lines, inside an open alert

The alert detail shows the log lines the watchdog saved around the alert (`logEvidence` from
`GET /admin/watchdog/alerts/:id`), one group per source: time, level, why it was kept (same request, same address,
service error) and, where the line has them, who, address, method, path, status, request ID, error code and database
statement shape. Only safe fields, never raw lines. An intruder can forge log lines, so read them as claims.

| It says                  | Meaning                                                                        |
| ------------------------ | ------------------------------------------------------------------------------ |
| No log lines were saved  | This alert takes no snapshot                                                   |
| Being collected          | Open the alert again in a few minutes                                          |
| No matching lines        | Collected and empty. It does not prove nothing happened                        |
| Only part could be saved | A read failed or the size limit cut lines                                      |
| Not available, skipped   | The reason is shown: not configured, unreachable, timeout, hourly limit, other |

There is no copy or download button. Any admin who can open the alert can see these lines.

The eight caps are edited at **Admin → Settings → watchdog** (`/admin/settings/watchdog`). Only an admin sees that
screen. Defaults: enabled off, delay 60 s, window 60 s, 100 rows, 64 KiB, 20 alerts per hour, 5 s timeout, 3 attempts.
