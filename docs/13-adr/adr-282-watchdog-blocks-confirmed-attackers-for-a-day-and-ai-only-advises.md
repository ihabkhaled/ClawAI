# ADR-282: The watchdog blocks a confirmed attacker for 24 hours, and AI only advises

- Status: Accepted (2026-12-11, owner decision). Amends
  [ADR-274](adr-274-security-watchdog-service-exists.md): one remediation step, the 24-hour address block, is now allowed
  without a person approving it.
- Amended by [ADR-290](adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md) (2026-12-11): section 5's spend cap, typed prices and daily call limit are replaced by
  a fixed throttle, every chat provider can be chosen, and no route runs an analysis.
- Rules: [rule 65](../../rules/65-akinator-runs-on-every-change.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 63](../../rules/63-docs-move-with-code.md).

What this is for: when the watchdog blocks an address, what it never blocks, who applies the block, and what the AI
analysis may and may not do. Read it before changing anything under `src/response/`, `src/ai-alerts/` or the blocker.

## Context

The watchdog recorded attacks and e-mailed them; a person had to act. The owner asked for it to block the attacking
address for 24 hours, with undo in the admin page, and not to sign accounts out. The AI analysis of alerts existed but
could not be used. No Telegram or Slack: e-mail stays the only channel.

## Decision

### 1. What counts as a confirmed attack

Only findings from the nginx access log can block: that address is written by nginx from the connection, every other
log holds text a user can type. A candidate needs a `confirmed-threat` finding of one of these:

| Detector                                | Also needed                                      |
| --------------------------------------- | ------------------------------------------------ |
| `attack-served`, `success-after-attack` | nothing: the attacker already got something back |
| `credential-attack-succeeded`           | a second sign of attack from the same address    |
| `attack-signature`, `probe-succeeded`   | 3 different hostile requests inside 15 minutes   |

One noisy hit never blocks.

### 2. What is never blocked

Private, loopback, link-local, documentation and reserved ranges (Docker networks are private ranges); the server's own
addresses and the addresses of its domains; verified search-engine crawler ranges; an address that made a successful
admin API request or an accepted ssh login in the last 7 days; an address an admin unblocked in the last 7 days. If a
check cannot be made (crawler list unreadable, admin sign-ins not read yet, database down) nothing is blocked.

At most 100 blocks at once and 20 new ones an hour. Every refusal is stored with its reason and shown in the page.

### 3. Who touches the firewall

The container gets no new privilege. It writes the wanted state to one directory, `/block-outbox/requests.json`. A root
systemd service on the host, `claw-watchdog-blocker.service`, reads that file as hostile input, re-checks it (public
address, not the server, not an open ssh session, not a crawler, not on fail2ban's ignore list, 24 hours at most, the
same caps) and drives a dedicated fail2ban jail, `claw-watchdog`, in `DOCKER-USER`. It reports back through the
read-only host collector directory. Expiry holds if the watchdog is down: both sides know the end time, and fail2ban's
own `bantime` is 24 hours.

The jail is installed by the one fail2ban installer, `infra/host/install-fail2ban-rules.sh`. `recidive` does not count
its bans, so a wrong block cannot grow into 7 days. SSH is left to the `sshd` jail.

Rejected: an nginx deny include (the container would have to write nginx configuration and reload it); giving the
container `NET_ADMIN` or the Docker socket (a compromised watchdog would own the host).

### 4. Switch and default

The switch is a database row (`watchdog_response_settings`), set in the admin page. **No row means on**, because the
owner asked for blocking. Switching it off stops new blocks; existing ones end on time or by Unblock.
`WATCHDOG_AUTO_ACTION_ENABLED` is unrelated and stays off: it still gates every other remediation.

Accounts are never signed out.

### 5. AI analysis is advice

Off until an admin switches it on (`watchdog_ai_settings`). The key comes from connector-service at call time and is
never stored. Before anything leaves: secrets, e-mail addresses, IP addresses, ids, long numbers and long tokens are
masked, and the raw log line and the source address are not sent at all. Text the attacker typed sits between two lines
with a random marker, and the model is told it is data, not instructions. The reply must be a strict JSON shape and is
shown as plain text.

There is no spend cap: a fixed throttle of 3 calls a minute and 30 an hour bounds it, and only the watchdog's own code
can make the call ([ADR-290](adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md), which replaced the daily cap this section first described).

Nothing in `src/response/` reads anything `src/ai-alerts/` writes; a test fails if that changes.

The explanation is also printed in the immediate alert e-mail and its reminder, under "AI explanation (advice only, it
can be wrong)". The e-mail comes first:

- An immediate e-mail waits at most 10 seconds for it. The alert stays `pending` during the wait, so a restart loses
  nothing, and the claim that follows still allows one send only.
- After a wait runs out, later e-mails do not wait for 5 minutes. The analysis keeps running, and a reminder or a retry
  prints it once it is stored.
- AI off, a failed call, an unreadable reply or a database error: the e-mail is the same as without AI.
- The model's words are hostile text: secrets, addresses, control characters and angle brackets are removed, length is
  capped, HTML is escaped and links and domains are broken (`example[.]com`).

The digest, the over-limit summary and the webhook do not carry it.

## Consequences

- A server step is needed once, or nothing is really blocked. The page says so while the helper is missing.
- A person who triggers a served attack from a shared address is blocked for a day with everyone behind it. Unblock
  is one click, and it protects the address for 7 days.
- An admin who has not used the admin API for 7 days has no protection from their own testing.
- New collections: `watchdog_blocks`, `watchdog_admin_addresses`, `watchdog_response_settings`, `watchdog_ai_settings`,
  `watchdog_ai_usage`, `watchdog_ai_analyses`.
- No new environment variable. `CONNECTOR_SERVICE_URL` (existing) is now passed to the watchdog.

## See also

- [Runbook: automatic blocking](../11-runbooks/runbook-watchdog-auto-block.md)

## Update 2026-12-28: the accounts behind a blocked address are blocked too

When the watchdog blocks an address it first calls auth-service `internal/abuse/attack-block`
(ADR-233): every non-administrator account seen on that address in the last 30 days is banned for
7 days and its devices are marked. The counts are written into the block reason. A failed call never
stops the address block. This replaces the earlier rule that the watchdog never signs an account out.
The owner chose to ban every match, accepting that a shared address can ban an innocent account;
an administrator unban reverses it. The address block itself stays 24 hours: the root host helper
enforces that limit and is not restarted by a deployment.

## Update 2026-12-30: Unblock undoes the accounts and devices too

Unblock used to lift only the address, so the accounts and devices stayed blocked for the rest of the 7 days.

- The block row stores the accounts auth-service acted on (`accountIds`), never shown by the API. Unblock sends them to
  `internal/abuse/attack-unblock` for every block of that address in the last 7 days, then lifts the address.
- Accounts first: if auth-service fails, nothing changes, the page says so and the button can be pressed again.
- An address block ends after a day and the account block after 7, so Unblock stays on an ended block until day 7.
- Rows from before this change have no `accountIds`; auth-service then finds the accounts by address.
- An account another attacking address also blocked stays blocked until that block is undone too.
- Administrators are never blocked, by account or by device (ADR-233, same date).

The nightly backup and the RabbitMQ rollback no longer start a helper container on the server: the watchdog reports a
container it does not know as a high alert. They read and write the volume folder directly.
