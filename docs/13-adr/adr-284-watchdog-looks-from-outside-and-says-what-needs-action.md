# ADR-284: The watchdog looks at our host from outside and says what needs action

- Status: Accepted (2026-12-11, owner brief). Adds to
  [ADR-278](adr-278-watchdog-attack-outcome-and-grouping.md) and
  [ADR-276](adr-276-watchdog-host-collector-explorer-and-fail2ban-records.md).
- Rules: [rule 63](../../rules/63-docs-move-with-code.md), [rule 69](../../rules/69-security-pass-on-every-change.md).

What this is for: why the watchdog checks our own public host, ties CVEs to probes, marks deployments, scores the month,
exports to a SIEM and has an on-call view. Read it if you change anything in `apps/claw-security-watchdog/src/operations/`
or `tools/security/attack-replay.mjs`.

## Context

The watchdog read logs and host snapshots, all from inside. Nothing noticed a database port opened to the internet. A probe
for a CVE looked the same whether or not we ran the affected version. A jump in alerts could not be tied to a deployment.
"Is everything watching?" and "what do I have to do now?" had no single answer, and an outside SIEM could not read events.

## Decision

No new environment variable and no new setting. Everything is read-only; nothing here acts on the server.

1. **Exposure check** (every 6 hours). A fixed list of ports, the TLS handshake (certificate, retired protocols), five
   security headers and six private files. The only target is the first entry of `WATCHDOG_MONITORED_DOMAINS`, which must be
   a plain host name; no request, setting or database row can name another. A problem raises an event when it first appears
   and an info event when it is gone. A part that could not be checked is never reported as fixed. The log watcher skips the
   check's own requests, recognised by a random per-process user agent on an exact `GET` of one of its paths.
2. **Exploit watch** (every 15 minutes). The CVEs that probe signatures name are matched against a committed advisory table,
   the lockfile baked into the watchdog image and the container images the host collector lists. "Probed and we run an
   affected version" is a confirmed threat. Unreadable inventory reads as unknown, never as safe.
3. **Deployment markers** (every minute). `.deploy/history.log` is mounted read-only; each new line becomes an info event,
   and the dashboard shows new alerts in the hour before and after.
4. **Watcher status.** One summary of every watcher heartbeat and every job above, naming those not reporting.
5. **Monthly posture score.** 100 minus a fixed rule table (`posture-score.ts`), each rule capped. Every deduction carries
   its rule, count and examples. The running month is computed on read; past months are what was recorded then.
6. **SIEM export.** `GET export?dataset=events&format=cef|ocsf`: CEF lines, or OCSF 1.3.0 Detection Finding (class 2004)
   JSON. Same admin check, redaction and row cap as the other exports.
7. **On-call view.** Only open high alerts and attacks that got content back, without snoozed, resolved, suppressed and
   edge-refused noise; one tap acknowledges.
8. **Attack replay.** `node tools/security/attack-replay.mjs --target=https://localhost` sends recorded request shapes and
   says whether each was refused. The target is refused unless every address it resolves to is loopback, the connection
   is pinned to that address, redirects are never followed and no flag overrides this.

## Why

- A fixed target and a fixed list make the outside check impossible to turn into a scanner of other people's hosts.
- A committed advisory table, not a live feed: the production image has no npm, and a CVE only matters here once a probe
  signature names it. A test fails when a signature names a CVE the table lacks.
- A rule table, not a model: the score has to explain itself.

## Consequences and limits

- The outside check runs on the same host, so a provider firewall in front of the server is not what it sees.
- Version ranges in the advisory table are maintained by hand.
- Package versions are those of the lockfile when the watchdog image was built.
- fail2ban does not ban the check because its requests arrive from the Docker network, which `ignoreip` covers.
- The retired-protocol probe offers TLS 1.0 and 1.1 on purpose; a code scanner may flag it.
- The replay cannot know whether a local port is a tunnel to somewhere else.

## Usage of the replay

```bash
NODE_EXTRA_CA_CERTS=certs/rootCA.pem node tools/security/attack-replay.mjs --target=https://localhost
node tools/security/attack-replay.mjs --target=https://localhost --from=exported-events.json
```

Shapes come from `infra/security-samples/attack-shapes.json` or an events file exported as JSON. Exit 0: all refused;
1: at least one got through; 2: nothing could be concluded.
