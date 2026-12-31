# ADR-233 — Automatic, reversible suspension of abusive accounts; banned devices; session-closing fixes

- **Status:** Accepted
- **Date:** 2026-11-28
- **Deciders:** owner (order of 2026-11-28), lead agent
- **Context links:** [ADR-222](adr-222-sign-up-abuse-defences-and-internal-surfaces.md) (device hashes, one trial per
  device, the farm accounts), [ADR-230](adr-230-security-rate-limits-fail-closed.md) (fail-closed limiters),
  [ADR-106](adr-106-multi-tab-sessions-and-remember-me.md) / [ADR-112](adr-112-revoked-sessions-stop-at-the-guard.md)
  (sessions, revocation), [ADR-200](adr-200-admin-can-ban-set-passwords-and-see-presence.md) (the ban this builds on),
  [rules/16](../../rules/16-authentication-and-authorization.md), [rules/43](../../rules/43-account-state-disclosure-and-transactional-email.md),
  [service guide, "Abuse defence"](../04-backend/service-guide-auth.md#abuse-defence-adr-233)

## Context

Owner order, 2026-11-28: "DDoS from the same script, device or VM; block suspicious devices; hacking trials caught,
blocked and banned, and their user in ClawAI gets banned; secure tokens, JWT, sessions and state."

What existed: per-route limiters keyed on address (ADR-147, fail closed since ADR-230), proof of work and captchas on
sign-up and on sign-in after failures, one trial per device (ADR-222), an admin ban (ADR-200) and session revocation
(ADR-112). What did not: nothing reacted to an account that was **already signed in** and then hammered, probed or
scanned; a banned account's machine could open a new account the next minute; and a few session closers did not
actually close the access token.

## The rule that shapes everything

**A victim is never punished.** What an attacker does TO an account (failed sign-ins, guessed tokens, floods against its
address, a stolen refresh token) is the attacker's act. It slows or blocks the attacker's address and device (the
existing limiters) and never suspends the account it targets. Only a signal produced by the actor's OWN valid access
token can count towards suspending that account. Everything below follows from this.

## Decision

### 1. Signals (`AbuseSignalCode`) and what they can do

| Signal                 | Source (wired today)                                                                                       | Counts toward suspension | Why                                                                                                                |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `RATE_LIMIT_TRIPPED`   | auth-service global exception filter: a 429 on a request that carried a valid access token                 | yes                      | The global throttler keys an authenticated request on the user id, so the budget spent is the account's own.       |
| `FORBIDDEN_PROBE`      | the same filter: Nest's plain `ForbiddenException` from the role / permission guards, with a valid token   | yes                      | A token asking for routes it may not use. A `BusinessException` 403 (self-ban, banned account) is not a probe.     |
| `SSRF_REFUSED`         | `POST /internal/abuse/signals` (service token): another service reports its SSRF guard refused the account | yes                      | Reported by live, plugin, research and workspace since 2026-11-28 (amendment "signal reporters").                  |
| `TOKEN_REUSE`          | `TokenSessionManager.rotate`: a refresh token replayed after rotation (past the 30 s grace)                | **never**                | Whoever replays a token is not the account's authenticated self; the family is revoked and an admin sees the flag. |
| `BANNED_DEVICE_SIGNIN` | `LoginScreeningService.recordSuccess`: an existing account signed in on a device a banned account used     | **never**                | Family and office machines are shared. Flag for an administrator, nothing else.                                    |

A request with no valid token has no `user`, so a failed sign-in, a bad token or a flood on a public route produces no
signal for anyone. The existing sign-up velocity, device trial and network rules of ADR-222 are unchanged and already
refuse; they are not re-counted here.

### 2. Thresholds, durations and the kill switch (DB-level, conservative)

All values live in `SystemSetting` under `security.abuse.*` (editable through the admin system-settings API, cached 15 s
per replica). Absent, empty, unparseable or out-of-range reads as the default, so a typo cannot make a threshold
aggressive. The `abuse-defense` seeder v1 creates the nine rows so they are visible; it never overwrites an edit.

| Key (`security.abuse.` +) | Default | Bounds        | Meaning                                                                                |
| ------------------------- | ------- | ------------- | -------------------------------------------------------------------------------------- |
| `autoSuspendEnabled`      | `true`  | true / other  | Kill switch. **OFF records every signal and suspends nobody.**                         |
| `windowMinutes`           | 15      | 1 - 1440      | Fixed counting window.                                                                 |
| `rateLimitTrips`          | 300     | 1 - 1,000,000 | 429s on authenticated routes in one window (a stuck client does not reach this).       |
| `forbiddenProbes`         | 200     | 1 - 1,000,000 | Role / permission refusals in one window (a polling bug does about 10 an hour).        |
| `ssrfRefusals`            | 10      | 1 - 1,000,000 | SSRF-guard refusals in one window (one is a typo, ten is a scan).                      |
| `firstSuspensionMinutes`  | 60      | 1 - 525,600   | Rung 1.                                                                                |
| `secondSuspensionMinutes` | 1440    | 1 - 525,600   | Rung 2 (24 h).                                                                         |
| `thirdSuspensionMinutes`  | 10,080  | 1 - 525,600   | Rung 3 (7 d), repeated for every later suspension.                                     |
| `escalationWindowDays`    | 30      | 1 - 365       | A suspension older than this, or one an administrator lifted, no longer counts upward. |

### 3. The response: temporary, escalating, reversible

- At the threshold the account is suspended for the next rung of **1 h, 24 h, 7 d**. Never permanent: a permanent ban is
  only ever an administrator's act.
- The suspension **is the existing ban** (`users.banned_at / banned_until / ban_reason = 'AUTO_ABUSE:<code>'`,
  `banned_by_user_id = NULL`), so sign-in, refresh and every admin tool already honour it, and a timed ban lifts itself
  by the clock. `abuse_suspensions` is the audit row (level, reason code, **evidence counts only**, who lifted it); both
  are written in one transaction.
- Every session is closed AND the ids are published (ADR-112), so the account's access tokens stop working now.
- Never applied to an `ADMIN` or the super administrator (a probing admin is a human's call, and locking the last admin
  out is worse than the abuse). The threshold crossing is logged instead.
- **Lifting is the existing unban** (`POST /users/:id/unban`), extended: it marks the running suspension lifted (who,
  when) and lifts the account's banned-device marks. `GET /admin/users/:userId/abuse` shows suspensions (active, lifted,
  served), stored signal buckets and the two flags.
- One decision per minute per account (Redis lock), so two signals landing together cannot suspend twice.

### 4. Banned devices

A **lifetime** ban (an administrator's) marks every peppered device hash the account used (`banned_device_marks`; the
same HMACs as `user_devices`, no raw value). Then:

- A **new sign-up** from a marked device is refused after the bot check, before anything that costs DNS or a counter:
  `403 SIGNUP_UNAVAILABLE`, a generic code with no reason and no retry hint. It depends on the device alone, never on
  the address, so it is no enumeration oracle (rule 43).
- **Other existing accounts** on that device are NOT banned. Their next sign-in writes a `login_on_banned_device` event
  and an uncounted `BANNED_DEVICE_SIGNIN` signal for an administrator.
- A timed ban or an automatic suspension marks nothing: a cooling-off is not a verdict on the machine.
- The mark has **no foreign key** to the user: deleting the abusive account must not free its device. Unbanning the
  source account lifts the marks. The seeder backfills the accounts already banned for life.
- A request that sent no `device` object cannot be matched. ADR-222 already gives such a sign-up no trial.

### 5. What the user sees (rule 43)

An automatic suspension is an `ACCOUNT_BANNED` reply (only after the password verified, or on a refresh token the caller
already holds) with `bannedUntil` and `autoSuspended: true`. The client says "This account is temporarily suspended ...
unusual activity ... you can sign in again after {date}" in all 13 languages. It never names a signal, a count or a
threshold, and the reason string stays off the wire.

### 6. Token, JWT and session audit and fixes

The full table (finding, file:line, fixed or recommended) is in the
[service guide](../04-backend/service-guide-auth.md#token-jwt-and-session-audit-2026-11-28). Fixed here, because each
was a plain bug:

1. **Password reset** hard-deleted the user's sessions and published nothing, so an intruder's access token worked for
   up to 15 minutes after the reset that was meant to shut them out; and it wrote the new password before claiming the
   single-use token, so two requests with one token both rewrote it. Now: claim first, close with a reason, publish.
2. **Deactivating an account**, **issuing a temporary password** and **renaming** closed sessions without publishing the
   ids (same 15-minute hole). All closers now publish.
3. **Changing your own password** closed nothing. It now closes every OTHER login (the device in use keeps its session,
   like a rename) and publishes. This is user-visible: other devices are signed out.

Recommended, not changed (user impact or design): an absolute session lifetime (refresh slides forever), argon2
`needsRehash` on sign-in, an asymmetric JWT key, `verifyAccessToken<T>` (the generic variant) checking issuer and
audience, and removing the timing difference of the password-reset request (the SMTP send is awaited for a known
address only).

## Alternatives considered

- **Count failed sign-ins against the targeted account.** Rejected outright: it hands an attacker a one-line way to
  suspend anyone. Failed sign-ins keep slowing the attacker's address (ADR-147, ADR-222).
- **Suspend on a replayed refresh token.** Rejected: the owner is the victim of that theft. The family is revoked,
  which already shuts the thief out; an administrator sees the flag.
- **Ban every account on a banned device.** Rejected: shared family and office machines. Refusing new sign-ups and
  flagging the rest catches the farm without punishing a household.
- **Permanent automatic bans.** Rejected: automatic detection must be reversible by design; the ladder tops out at 7 d
  and an administrator decides what is permanent.
- **A separate lift control and a new "suspended" status.** Rejected: duplicate tooling. Reusing the ban columns means
  every sign-in path (password, VS Code, device) is already gated by `AccountBanGateService`.
- **New environment variables.** Rejected (DB-level settings rule): rows, not `.env`.

## Consequences

- A user whose own token trips a threshold is signed out of every device and refused for the rung's duration, with a
  clear message. At the defaults a normal heavy user never gets near it. A stolen access token used to flood would
  suspend its owner for rung 1 and close that session, which is the right containment; the administrator can lift it.
- The ban write is conditional (security review, 2026-11-28): it applies only while the account has no live ban, in the
  same transaction as the audit row. An admin ban (lifetime, or longer) set between the check and the write is kept, the
  suspension is reported `ALREADY_BLOCKED`, and nothing is downgraded.
- Detection needs Redis (counters fail open: no counting, no suspension, the request is unaffected). Signals are
  stored at most once a minute per (account, code), so a flood costs a row a minute, not a row a request.
- `abuse_signals` has no retention job yet (bounded growth: one row a minute per active flood). Superseded by the
  amendment "admin screen and retention" below.
- Other services must call the internal route to feed `SSRF_REFUSED` (and any per-service 429 / 403 signal); until
  they do, only auth-service's own authenticated 429s and 403s count.
- Deploy: the additive migration `20261128120000_abuse_auto_suspension_and_banned_devices` must be applied before the
  new code serves sign-ups (the banned-device lookup reads `banned_device_marks`). Rollback needs no schema change.

## What would make this stale

A change to the throttler key (if it stopped being the user id for authenticated requests, 429 would no longer be the
account's own act), a second way to sign in that skips `AccountBanGateService`, a service that starts reporting signals,
or a decision to let automation ban permanently.

## Amendment 2026-11-28: signal reporters

Supersedes "no service calls it yet" in section 1 and the matching consequence above. Four services now report
`SSRF_REFUSED` to `POST /api/v1/internal/abuse/signals`.

### The bar a report must clear

A report is sent only when all three hold:

1. the request is authenticated (no user id, no report);
2. **the user supplied the URL**, on a route where no platform code and no model can put its own URL;
3. the refused target points **inside** our network: an IP literal or a name that is internal, or a DNS answer that is
   not public. A typo, a dead name, plain http or an odd port on a public host, a 404, a timeout or a robots refusal is
   not one.

Point 2 is the "a victim is never punished" rule applied to provenance. A URL that a search engine returned, a model
wrote or the platform built is not the account's act, even when the account's token carried it.

Each reporter is a small per-service class (no new shared export, which would crash running dev containers). It returns
at once, uses a 2 s timeout, swallows every failure with one warning, sends at most one report per (code, user) per
minute per process (bounded map, 10,000 entries), and logs the host only. No new environment variable:
every service already had `AUTH_SERVICE_URL` and `INTER_SERVICE_AUTH_TOKEN`.

**Effective trigger:** with one report a minute per process, the default `ssrfRefusals` of 10 in 15 minutes means
probing in ten separate minutes of one window. A burst of a thousand probes in one minute counts once per process. All
four reporting services run one replica.

### Who reports

| Service           | User-supplied URL                                                        | Judged by                                       |
| ----------------- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| live-service      | a pasted HLS playlist (`POST /live/sources/resolve`, session create)     | the guard: literal or DNS answer not public     |
| plugin-service    | own MCP server: register, and refresh (a later DNS flip)                 | egress refusal: internal name or private answer |
| research-service  | the runtime crawl start URL (`POST /research/crawl/runs`)                | host syntax, then DNS                           |
| workspace-service | a typed `baseUrl` on `POST /workspace/oauth/test-pat`, only when refused | host syntax only (no DNS)                       |

### Deliberately not reported (provenance unknown, or not the user's act)

- research-service `POST /research/fetch`: chat-service's compare enricher calls it with the user's token for
  **search-result** URLs, and the coding agent's web tool and local crawler call it with model-chosen ones.
- research-service `internal/research/runs`: chat's `intent` can carry URLs the research planner wrote, and the
  platform's own site (the "what is this app" crawl; `.env.example` has `PUBLIC_SITE_URL=https://claw.local`, an
  internal name). Reporting there would have suspended users for asking about the product.
- `internal/research/fetch` and plugin-service's `web-fetch` tool: the model picks the URL.
- `POST /research/runs`: administrators only, who are never suspended.
- Redirect hops, crawled links, search hits, the live HLS proxy and workers (a public stream is shared by viewers who
  did not choose it), platform links and CDNs, plugin curated servers and GitHub import (fixed hosts), admin-set
  connector, provider and discovery base URLs, provider-returned image links, and every service-to-service URL.
- A plugin tool call to a stored server that now resolves inside: refused, not counted (register and refresh count).

### Open item: chat's pasted links

**Closed 2026-11-30 inside chat-service.** Instead of the DTO field proposed below, chat-service reports the signal
itself: `PastedLinkAbuseService` reads only the user's typed message, and only when it would open it (research on, or
a commanded "crawl <url>" in chat, on a plan with research). An address that is internal by name or form, or resolves
to a non-public IP, posts `SSRF_REFUSED` with source `chat-service` to `/internal/abuse/signals`, at most once a
minute per user across replicas. The platform's own host is excluded. Quotes, attachments, model output, search
results, regenerate and edit are never read. The original analysis follows.

The main real-world path, a user pasting an internal URL into chat, is refused by research-service but **not
counted**, because only chat-service knows which URLs the user typed. The fix is an additive field on the two
internal research DTOs (for example `userTypedUrls`), filled by chat-service only from the URLs detected in the
user's own typed message, never from the planner, the self-site crawl, quotes, attachments or tool arguments;
research-service then reports a failed URL only when it is in that list. A direct API probe of `POST /research/fetch`
stays uncounted until its platform callers move to a route that states provenance.

## Amendment 2026-11-28: admin screen and retention

Supersedes the consequence "`abuse_signals` has no retention job yet" and closes the gaps that left these controls
reachable by API only.

- **Tenth setting `security.abuse.signalRetentionDays`:** default 90, bounds 0 - 3,650, **0 = keep for ever**. Absent,
  empty, unparseable or out of range reads as 90, never as 0, so a typo cannot switch deletion off. The `abuse-defense`
  seeder is now **v2**, so installs that ran v1 get the row; existing rows are not overwritten.
- **Retention job** (`AbuseSignalRetentionService`, every 6 hours): deletes `abuse_signals` rows older than the
  setting, oldest first, by the indexed `created_at` (no migration): 1,000 ids per batch, at most 50 batches a run, one
  replica at a time under a Redis lock; Redis down skips the run. `abuse_suspensions` is never deleted. Consequence:
  the admin view's all-time flags (`bannedDeviceSignins`, `tokenReuseEvents`) count only the rows still kept.
- **Admin screen `/admin/security/abuse`**, a sibling of Sign-up protection rather than a section of it (that page is
  about unauthenticated sign-up and already holds five cards). Kill switch first; every `security.abuse.*` key with its
  default and range. Same permissions as the other security settings: view `ADMIN_SYSTEM_VIEW`, save
  `ADMIN_CREDIT_MANAGE`. The settings API validates only the key shape and a 2,048-character limit, so the bounds are
  enforced by the screen (a frontend test fails if they drift from the service). A direct API write outside them still
  reads as the default.
- **Abuse history** in the admin user detail dialog, over the existing `GET /admin/users/:userId/abuse`
  (`ADMIN_USERS_MANAGE`). Read-only; lifting stays the unban action.
- **`SIGNUP_UNAVAILABLE` has its own translated sign-up message** (13 locales) that gives no reason, names no device and
  promises no retry (rules/43).

## 2026-12-28 — expiring device marks, and the `ATTACK_BLOCK` reason

`banned_device_marks` gains a nullable `expires_at` and a new reason `ATTACK_BLOCK`. A device holding an unexpired
`ATTACK_BLOCK` mark is refused sign-in before the password is checked and refused sign-up, with the same generic
refusal as before. Lifetime-ban marks are unchanged: they refuse sign-up and only flag existing accounts. Unbanning
the source account lifts the marks. Nothing creates `ATTACK_BLOCK` marks yet; the watchdog caller is the next change.
Limits: a script or a faked browser sends no matching signature, and identical devices can share a fingerprint.

## Update 2026-12-28: block every account on an attacking address

The security watchdog can call `internal/abuse/attack-block`. It bans every non-administrator
account seen on the address and marks its devices until the ban ends. Owner decision: ban every
match, accepting that a shared address can ban an innocent account; the unban reverses it.
`ATTACK_BLOCK` is a suspension reason code, never reportable through `signals` and never counted.
Nothing calls the endpoint until the watchdog change that follows.

## Update 2026-12-30: the watchdog calls the attack block

The two sentences above that say nothing creates `ATTACK_BLOCK` marks, or calls the endpoint, are history: the security
watchdog's block step calls `internal/abuse/attack-block` for an address it blocks (7 days, accounts seen in the last 30).
A failed call is logged and the address is still blocked.

## Update 2026-12-30: administrators are never blocked, undo is complete, no device is not a way in

Replaces "refused sign-in before the password is checked" above.

- **Administrators are never blocked.** The block skipped administrator accounts, but the device check at sign-in ran
  before the account was known, so an administrator sharing a browser with a banned account was locked out for 7 days.
  The check now runs after the password is verified and before a session exists, and lets administrators and the super
  administrator through. `isAdministrator` is the one definition. Owner rule: ban every match, administrators exempt.
- **A request without `device` is not waved through.** It is refused when an attack-blocked device was used by that
  account, or was last seen on that address (sign-up: the address only). Cost: a client that sends no device from such
  an address is refused while the mark lasts, unless it is an administrator.
- **`internal/abuse/attack-unblock`** undoes one attack block: its bans, by start time within a minute, and its device
  marks. A ban from another attack block, another rule or an administrator stays, and so do lifetime marks.
- Rejected: checking the device before the password and exempting administrators by typed address. It would tell a
  stranger which addresses are administrators.

Limits: a made-up `device` object still passes the device check (the account ban does not depend on it). With the right
password, a blocked device gets the generic 403; with a wrong one, the normal invalid-credentials answer.
