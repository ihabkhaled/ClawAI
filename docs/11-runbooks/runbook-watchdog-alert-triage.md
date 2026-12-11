# Runbook: I got a watchdog alert. Did the attack succeed?

What this is for: deciding, in a few minutes, whether a security watchdog alert about a web request worked, and what to do next.
Who reads it: the operator who receives the alert email or sees the alert on `/admin/security/watchdog/alerts`.

Words used here are defined in the [glossary](../04-backend/watchdog-glossary.md). What each alert kind means is in the
[detector catalog](../04-backend/watchdog-detector-catalog.md). The pages, and the notes, snooze, resolve and suppression
controls: [dashboard guide](../05-frontend/watchdog-dashboard-guide.md).

## The short path

1. Read the **outcome**.
2. Read the **status** and the **bytes sent**.
3. Check the **related events** from the same address.
4. Check the **ban**.
5. Follow your branch below.

## 1. Read the outcome

The outcome is on the alert and in the email. Scans where everything was refused at the edge are not in the main alert list;
look in the "Refused at edge" view. An alert can fold many requests, so open the details and read the count per
outcome. One `served` among forty refusals is the one that matters.

| Outcome             | Did the attacker get content?        | Go to                                     |
| ------------------- | ------------------------------------ | ----------------------------------------- |
| Refused at the edge | No. nginx said no. No service saw it | [Nothing came back](#a-nothing-came-back) |
| Rate-limited        | No                                   | [Nothing came back](#a-nothing-came-back) |
| Refused             | No                                   | [Nothing came back](#a-nothing-came-back) |
| Not found           | No                                   | [Nothing came back](#a-nothing-came-back) |
| Redirected          | No. The target is not logged         | [Nothing came back](#a-nothing-came-back) |
| Served              | **Yes, something was returned**      | [Served](#b-served)                       |
| Server error        | Unclear. The request broke something | [Server error](#c-server-error)           |
| Unknown             | Unclear. Never read it as safe       | [Unknown](#d-unknown)                     |

No outcome on the alert? Either its kind has none (most database, container, host and MCP alerts), or it is older than
the outcome feature. Use the detector catalog's "What to check" for its kind.

## 2. Read the status and the bytes sent

Open **Show details**. You see the method, path, status, bytes sent, user agent, referer and the raw log line.

- `404` with a very small body (about 150 bytes) is nginx's own refusal page.
- `200` or `206` means content left the server. The byte count says how much.
- A page that answers every address with the same normal page also returns `200`. The byte count then equals that page's size.
  You still have to prove it.

## 3. Check the related events

The details show how many other alerts and events came from the same address in the last 24 hours. To see them, search
`ip:192.0.2.7` (use the real address) on the Events page.

Look for:

- any request from this address with outcome `served`, `server-error` or `unknown`;
- a `probe-succeeded` or `credential-attack-succeeded` alert;
- the details saying the address had signed in, or reached an admin route, before this request.

If any of these is true, treat the whole thing as [Served](#b-served), whatever the first alert said.

## 4. Check the ban

The details list the bans fail2ban recorded for the address, with the time and the jail. To check on the server:

```bash
sudo fail2ban-client status claw-nginx-scan          # "Banned IP list"
sudo grep -F '192.0.2.7' /var/log/fail2ban.log       # every Found / Ban / Unban line
```

No ban does not mean the attack worked. fail2ban needs 2 matching probes in 1 hour, and not every attack matches its filter.
The watchdog blocks a confirmed attacker itself for 24 hours, in the `claw-watchdog` jail: see **Blocks** in the admin
page and [the auto-block runbook](runbook-watchdog-auto-block.md). The other jails are listed in
[host hardening, section 3](runbook-production-host-hardening.md#3-fail2ban-the-files-are-in-the-repository-infrafail2ban-adr-232).

## 5. What to do

### A. Nothing came back

1. Do steps 3 and 4.
2. If nothing else from the address succeeded, **acknowledge** the alert. No other action.
3. If the same address keeps coming back and is not banned, you may ban it by hand:
   `sudo fail2ban-client set claw-nginx-scan banip 192.0.2.7`.

### B. Served

1. For `attack-served` or `probe-succeeded`: go to
   [the served-attack runbook](runbook-watchdog-served-attack.md) now.
2. For SQL-injection or XSS text on an application route (severity Medium, "needs review"): a `200` is not proof. A search
   page answers `200` to any text. Find the route, compare the byte count with a normal request to the same route, and try the
   request on a **local** copy, never on production. If the answer held data it should not, go to the served-attack runbook.

### C. Server error

The request made something fail. An injection that causes a `500` can be close to working.

1. Find the service that owns the path (`infra/nginx/locations.conf`; anything outside `/api/` is the frontend).
2. Read its log around the alert time: `sudo docker logs --since 2h claw-<service>`.
3. Reproduce it on a local copy and fix it. If the log shows data was read or changed, go to the served-attack runbook.

### D. Unknown

The status could not be read from the log line.

1. Read the raw line in the alert details, then find it on the server:
   `sudo zgrep -h '^192\.0\.2\.7 ' /var/log/claw-nginx/access.log*`.
2. If you can read the status there, follow the matching branch.
3. If you cannot, follow [Served](#b-served).

## Worked example: `/etc/passwd` requests (2026-12-10)

The address below is a documentation address (`192.0.2.7`), not the real one.

The alerts:

```
10:08:03  GET /..%2F..%2F..%2F..%2F..%2F..%2Fetc%2Fpasswd
04:26:42  GET /@fs/etc/passwd
04:26:37  GET /@fs/etc/passwd?raw
04:26:37  GET /@fs/etc/passwd?import&raw??
04:26:37  GET /@fs/etc/passwd?raw??
```

The four requests at 04:26 are now one campaign alert in the "Refused at edge" view. It reads like this (the first words name
the probe family):

```
Path-traversal scan from 192.0.2.7: 4 requests in 5 seconds, all refused at the edge. Nothing was served.
```

Each request on the Events page reads like this:

```
Path-traversal attempt refused at the edge (404, 146 bytes): "GET /@fs/etc/passwd?raw"
```

The request at 10:08 came hours later, so it is a separate alert.

1. **Outcome:** Refused at the edge. nginx matched its scanner rules and answered by itself.
2. **Status and bytes:** `404`, 146 bytes. That is the size of an error page, not of a password file.
3. **Related events:** search `ip:192.0.2.7`. In this example every request was refused. Nothing was served, and the address
   never signed in.
4. **Ban:** the `/@fs/` requests match the `claw-nginx-scan` jail. Confirm it in the details or with `fail2ban-client`.
5. **Action:** branch A. Acknowledge. Nothing was read.

The same lines with status `200` would be a different story: kind `attack-served`, severity Critical, verdict Incident, and an
email at once with `ATTACK SERVED` in the subject. That goes straight to the
[served-attack runbook](runbook-watchdog-served-attack.md).
