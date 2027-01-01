# Claw Security Watchdog — Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

## Service overview

Watches the production host (server logs, network, nginx, containers, MCP, Postgres/Redis/Mongo,
TLS certs, known vulnerabilities), runs AI models to analyze and safely verify suspicious events,
and alerts an admin via dashboard + email. Full contract and env vars: [`README.md`](README.md).

**HTTP surface** (`src/http/server.ts`, port 4100, plain http, no host port): `GET /api/v1/health` (liveness, health-service and the container check), `GET /health/heartbeat` (the watchers' and hash chain's verdict, never routed), `GET /health/public-check` (the same verdict as `{ok}` only; nginx routes it as `/api/v1/watchdog-check`, ADR-285), `/api/admin/watchdog/{alerts,alerts/search,alerts/:id,alerts/:id/ack,alerts/:id/{notes,snooze,resolve,triage},alerts-bulk-ack,suppressions,suppressions/:id/revoke,false-positives,heartbeats,heartbeats/history,events,insights,actions,actions/search,export,dashboard,signals,addresses/:ip,on-call,posture,ops-status,response,response/settings,response/blocks,response/blocks/:id/unblock,row-flagging,row-flagging/settings,ai,ai/settings,ai/analyses/:id}` (the dashboard API; nginx routes exactly these as `/api/v1/admin/watchdog/*`, the service checks the admin JWT and the live session through auth-service's internal `sessions/:id/state`, failing closed) and `/watchdog/admin/*` (settings, never routed). Both admin prefixes sit behind the request limit and forged-token ban in `src/alerting/http/admin-api-gate.ts`. A path with `..`, a backslash or an encoded dot or slash is refused.

**This is not a NestJS service** — unlike every other `apps/claw-*-service`, it has no DI
container. Each watcher is a plain module under `src/watchers/<domain>/index.ts` exporting a
`start()` function, dynamically imported by `src/main.ts` (`fs.readdir`, no hardcoded list). Keep
it that way: do not introduce `@nestjs/*` here, and do not add your watcher's name to `main.ts`.

A new compose container goes into `DEFAULT_KNOWN_COMPOSE_SERVICES` (`src/watchers/container/known-services.ts`), or the container watcher flags it as unknown. `research-browser` (ADR-292) is listed there and is not an allowed egress source: its only way out is `scraper-egress`. `research-worker` (the Deep research job worker, research-service's image with `RESEARCH_ROLE=worker`) is in both service lists and in `src/watchers/network/allowed-egress.config.ts`, because it makes the same searches and page reads as `research-service`. `incident-service` and its database `pg-incident` are listed although most hosts do not run them (optional, off by default): only a container that was seen running and then disappears raises `container-missing`.

## Ownership

- `src/shared/*` is the shared skeleton. Treat it as a stable contract: `event-bus.ts`,
  `mongo-client.ts` and `feature-flags.ts` export exactly what README.md documents. If your
  watcher needs something new from one of these files, add an export, don't change the shape of
  an existing one out from under every other watcher.
- `src/main.ts` is owned by the skeleton, not by any watcher. It needs no edit when a watcher is
  added or removed.
- `src/watchers/<your-domain>/` is yours alone once you create it. One subsystem agent per
  directory; never edit another watcher's directory.

## Baseline rules that still apply

This workspace is still a Claw backend service for everything that isn't Nest-specific:
[`docs/04-backend/backend-service-baseline.md`](../../docs/04-backend/backend-service-baseline.md)
— no `any`, no `console.log` (use `src/shared/logger.ts`), no `!` non-null assertion, no
`process.env` outside a dedicated config reader, every function has an explicit return type, no
default exports, every third-party library wrapped in its own utility file (`src/shared/logger.ts`
is that wrapper for `pino`; add one the same way for any new library).

## Safety defaults (do not change without an ADR)

- One action needs no approval (ADR-282): a confirmed attacker is blocked for 24 hours. The container only writes a request
  file; `claw-watchdog-blocker.service` on the host re-checks it and applies it through fail2ban. Keep the never-block
  rules and the caps. AI analysis is off by default and never blocks. Everything else still obeys the flag below.
- The AI analysis call uses no credit or quota ([ADR-290](../../docs/13-adr/adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md)), so: never add a route (here or
  in another service) that runs it; only the timer and the before-e-mail path call `AlertAnalyst`; never make the
  3-a-minute / 30-an-hour throttle configurable; never send the key to anything but `https`. A guard test checks the
  callers.

- Own-work passes ([ADR-332](../../docs/13-adr/adr-332-our-own-work-is-named-by-a-signed-short-lived-pass.md),
  [ADR-336](../../docs/13-adr/adr-336-unattended-work-signs-on-the-server-and-admins-can-block-by-hand.md)): a pass
  labels, it never hides. Never add an evidence kind that means harm or access to the allow-list, never give the
  host-submit door another actor or an address scope, never trust a key without an end date.
- Whatever a block does elsewhere, Unblock must undo: `BlockService.unblock` frees accounts and devices first and fails
  loudly. A new side effect of a block ships with its undo.
- No script of ours may start an unknown container on the server; it raises a high alert here.
- A hand-made block goes through `BlockService.blockByAdmin`, never around it. No override for the never-block rules.
- `WATCHDOG_AUTO_ACTION_ENABLED` (`src/shared/feature-flags.ts`) is hard-defaulted to `false`.
  Every watcher that can take a remediation action (stop a container, ban an IP, rotate a
  credential, …) MUST check this flag immediately before acting and treat anything other than the
  literal string `"true"` as off.
- This service has its own MongoDB, never shared with another service's database, never bound to
  a public port. See [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md).

## Commands

```bash
npm run dev
npm run build
npm run typecheck
npm run lint
npm test
```

## Per-workspace docs this file does not duplicate

Root [`CLAUDE.md`](../../CLAUDE.md) and [`AGENTS.md`](../../AGENTS.md) for monorepo-wide rules
(QA evidence, security pass, git/hooks, docs-move-with-code). This file adds only what is
specific to `claw-security-watchdog`.

## Alerting: events become alerts (no AI needed)

`src/alerting` reads **`watchdog_events`** (severity `suspicious` / `confirmed-threat`) through
`WatchdogEventsPoller` (a 5 s poll; Mongo is standalone, no change streams; its cursor is saved in
`watchdog_poller_state`, so only a first run reads the `WATCHDOG_RETENTION_DAYS` backlog, and `start()` never
waits for it) and, as before, `watchdog_findings`. Identical events
collapse into ONE alert (`dedupeKey`, `occurrenceCount`, `lastSeenAt`);
the counter is idempotent by event order, so a restart never double counts. confirmed-threat is
high (one immediate email, at most 20 an hour, the rest in one summary; a sweep resends nothing but picks up any still
`pending`), suspicious is low (digest). The poller's cursor is the insert `_id`, never `detectedAt`. Alert status `stored` = kept, no email sent
(email disabled); `email-failed` = send threw; only `emailed`/`digested` mean a message left.

A send that fails on every channel goes to the outbox (`src/notify/send-outbox.ts`, `queueRetry`): 5 retries with growing
gaps, taken out before sending so nothing is delivered twice. A new kind of message must queue its failures there. The
self-test failing 3 times in a row sends one message at once (`src/notify/self-test-alarm.ts`). Filter triage state in
code (`isQuieted`), never as one query clause per triaged alert. An admin token without a numeric `exp` is refused.

What "identical" means ([ADR-278](../../docs/13-adr/adr-278-watchdog-attack-outcome-and-grouping.md)): for an event about a web
request it is (domain, source, kind, outcome CLASS, method, path, and a `confirmed-threat` apart from a `suspicious` one); for everything else it is (domain, source, summary). The classes
are `no-content`, `served`, `server-error`, `unknown`, so a served request never folds into a refused alert. Never put the status
or byte count in the key. The alert stores `kind`, the last `outcome` and `outcomeCounts`. The email carries the outcome and the
catalog guidance; a served one says `ATTACK SERVED` in the subject.

Campaign grouping (`src/campaign`, ADR-278): only a `suspicious` request that got no content is grouped; `served`,
`server-error`, `unknown` and every `confirmed-threat` keep their own alert. Events of one family sharing an address, path or
probe family join one campaign while it has been quiet no longer than `WATCHDOG_CAMPAIGN_WINDOW_MINUTES` (default 10), for
at most 24 hours (`CAMPAIGN_MAX_DURATION_MS`; it bounds the candidate search on both sides). A
campaign is `noise` only while every request was refused at the edge: hidden from the main list, never auto-closed. A
suppression rule can never hide `served`, `server-error` or `unknown`.

Alerts carry `category`: `monitoring-gap` (ONLY `rawEvidence.kind` monitoring-gap / config-source-unavailable, which
a watcher declares for a gap in its own inputs) or `threat`. Tamper signals (source `watchdog-self-protection`: a broken
log chain, a silenced watcher) are always threats: they email and never auto-close. A log source that WAS readable and
stops being readable emits a `suspicious` `log-input-lost` event (a source never readable stays a quiet idle). A recurrence
that reopens an ACKNOWLEDGED alert is a new occurrence: the alert goes back to pending and can email again (not for gaps or
stale backlog). `AlertResolutionSweeper`
(on start, then every 10 min) auto-acknowledges gap alerts not seen for 6 h (`acknowledgedByUserId: 'system'`,
`resolvedReason: 'not-seen-for-6h'`); threats are never auto-closed; a newer event reopens a closed gap alert.

Under load: the event queue holds 10000 events (1000 more for confirmed threats), writes 500 at a time, and past that
drops, counts and reports one `monitoring-gap` (source `watchdog-event-queue`). The alerts search must never `$lookup`
before it has paged: kind and verdict come from the alert's own fields (`explorer/alert-kind-backfill.ts` filled old
rows once). A query that runs per event needs an index and a bound on both sides.

The nginx traffic tailer (`createFileTailer`) starts at the END of an access log that already exists (`tail -f`), and at the first
line of one that appears later. Reading the history from byte 0 counted it as one burst and raised false "baseline 0" spikes and an
email on every restart (found on production 2026-12-06).

The log watcher's admin-route detector flags a 401/403 under `WATCHDOG_ADMIN_ROUTE_PREFIXES`, except under
`WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES` (default `/api/v1/users/me`): a signed-out browser pinging its own routes is not an attack.
A 403 reports on the first hit. A 401 reports only when one source reaches 10 in 5 minutes with no 2xx on an admin route in the
last 30 minutes (OPTIONS, HEAD and exempt paths never count as that 2xx); a tricky path or a same-line attack signature reports at once.

## Detector allow-lists and limits (production triage 2026-12-07)

Every event carries `rawEvidence.kind`; add it with any new emitter. An allow-list entry stays as narrow as these, and an error or an
unknown value fails toward alerting. Per-source maps are bounded (`src/watchers/bounded-map.ts`). A new kind also needs an entry
in `src/catalog/` (a test fails without it), then regenerate the document:
`UPDATE_CATALOG_DOC=1 npx vitest run src/catalog`.

- Every access-log finding carries an outcome (`src/outcome/`), stored as `rawEvidence.outcome`. An unreadable status is `unknown`,
  never a refusal; so is a 499 (client hung up) unless the line proves no service was asked. `scanner-probe.constants.ts` is a copy of nginx's `$claw_scanner_probe` map: change nginx first, then the list
  (a test compares them).
- Request text (method, path, referer, user agent, raw line) is hostile: store it through `src/outcome/http-evidence.ts`
  (redacted, capped).
- `attack-served` (confirmed-threat, critical, incident, immediate email): outcome `served` AND the request asks for a server file:
  a traversal in the path, a system file such as `/etc/passwd` or `/@fs/` in the path, or a file-like query parameter
  (`signatures/file-parameters.ts`) whose value IS such a path. A system file anywhere else in the query (a search for it), or a
  match only in the referer or user agent, is not escalated.
- `attack-signature` that got no content back (refused at the edge, rate-limited, refused, not found, redirected) is `suspicious`
  and low, however many families matched. With `served`, `server-error` or `unknown`: one family is medium, two or more are
  `confirmed-threat`.
- A joined finding (kind `a+b`: two detectors on one request) is `confirmed-threat` only when the request got something back
  (`served`, `server-error` or `unknown`); with a no-content outcome it is `suspicious`.
- Container: `/var/lib/docker/volumes/<name>/_data` is normal. Intended binds are normal only read-only: `claw-nginx` ->
  `/etc/letsencrypt`, `claw-log-shipper` -> `/var/lib/docker/containers`. A compose recreate name (`<12 hex>_claw-<service>`) is known
  only while `created`. Otherwise it stays `confirmed-threat`, and the message only says it looks like an interrupted
  deploy: anyone with Docker can fake name and image, so never lower or clear it. `claw-crawler-ranges-refresh` (named by `infra/host/refresh-crawler-ranges.sh`) is expected only with a
  `node:*-alpine` image. A container name resolves to a service only as written or after one `claw-` / `clawai-` prefix and a
  replica number: `x-mongodb` is unknown.
- Postgres `connection-spike` needs `WATCHDOG_POSTGRES_SPIKE_MIN_CONNECTIONS` (default 40) AND 2.5x the baseline, once per database per 6 h.
- Network: port 2224 is expected only while every public listener on it is `nydus-ex-api` (the hosting agent). A monitored service may
  reach port 443 of the hosts in `network/egress-hosts.config.ts` (only hosts its code calls; add one with the code that calls it).
  Addresses are the bounded union of DNS answers over 24 h; a host that does not resolve on this pass allows nothing.
- nginx: the spike threshold default is 600. An address with a 2xx on `/api/v1/admin` in the last 30 minutes stays `suspicious` for
  spike-plus-errors, never `confirmed-threat`. Requests are counted in time slices, so a busy address costs no more than a quiet one.
- Admin success has two readings (`request-path.ts`): `isAdminSuccess` EXCUSES and refuses tricky spellings; `reachedAdminRoute`
  NOTICES (success-after-attack) and reads `//api/v1/admin`, `%61dmin` and dot segments as the server would.
- `probe-succeeded` (confirmed-threat): a GET, HEAD or POST for a secret path answered 200 or 206. Secret: `.env*` and the `.git`,
  `.aws`, `.ssh`, `.docker`, `.kube`, `.svn` directories anywhere; then (outside `/_next/`) named files such as SSH keys,
  `wp-config.php`, `.htpasswd`, `.npmrc`, `credentials.json`, `package.json`, `docker-compose*.yml` and the Spring actuator pages;
  outside `/api/` also dumps, databases, keys, config files, logs and archives by extension. Under `/api/v1/` the last segment may be
  a user's file name, so only a `.env*` file or secret directory at the API root (`/api/v1/.env`) counts. The full lists are in
  `probe-succeeded.detector.ts`.
- `credential-attack-succeeded` (confirmed-threat): a 2xx sign-in from an address with 10 failed sign-ins, or an attack that marks
  the address (`marksSource`), in the last 15 minutes.
- `login-failure-flood` (suspicious): 50 sign-ins answered 401 or 429 from one address within 15 minutes, reported once an hour.
- A sign-in is a `POST` to one of `WATCHDOG_LOGIN_PATHS` (comma separated, default `/api/v1/auth/login`; an empty list means the
  default). Never hard-code the path in a detector.
- `error-rate-spike` reports once per log file per baseline window (10 min) and `auth-failure-burst` once per source per window.
  Neither puts a count in its summary: the summary is part of the alert's identity, so a count makes every line a new alert.

- Webhook text has angle brackets replaced (`src/notify/webhook-payload.ts`): it carries attacker text into a chat tool.
- When one file is both the access and the error log (production), only the access reader checks its timeline for tampering.

## Reading log files

- Every log is read through `watchers/log/follow-file.ts` (both the log watcher and the nginx traffic tailer). It polls the path, so
  a rename-style rotation is followed (the old file is read until the new one has content) and a file missing at start is read when it
  appears. Never go back to `fs.watch` on the file: it stays on the renamed one.
- It reads 256 KiB at a time and cuts a line at 64 KiB. Never read "everything new" into one buffer or string.
- Classic syslog lines carry no year. `auth-log.parser.ts` takes the latest year that is not more than a day ahead, so a December line read in January keeps the old year.
- Production reads `auth.log` as the host collector's copy (`/host-collector/auth.log`). Never mount the file itself (a single-file
  mount keeps the old file after logrotate, so sign-ins stop being seen) and never all of `/var/log` (other logs there hold
  secrets). A file in `WATCHDOG_HOST_COLLECTOR_DIR` older than 120 s is stale: the watcher goes idle `host-collector-stale`.
- A configured log path that is a directory (Docker makes one for a missing mount source) or unreadable, or a missing auth log, makes
  the `log` watcher idle, not active.
- Redis monitoring: the `redis` compose service declares the `watchdog_monitor` user on every start (no `aclfile`). Its grant, the
  one in `infra/watchdog-db-provision/provision.sh` and the commands the reader sends must stay equal; tests compare them.
- A new attack signature needs an attack case and its near-misses (`detectors/__tests__/signature-gaps.spec.ts`, `src/__corpus__/`),
  bounded repetitions, and a hostile unit in the timing test.

## Triage, dashboard, address profile, self-test

- `src/triage` (notes, snooze, resolve, bulk ack, suppression rules), `src/dashboard`, `src/ip-intel` (offline files only,
  never a live lookup), `src/notify` (webhook, reminder, weekly report), `src/self-test`. Contract:
  [explorer API](../../docs/04-backend/watchdog-explorer-api.md).
- The address ranges file is parsed in turns (never one blocking pass) and refused whole when it does not end with a newline (a
  cut-off download) or has more bad rows than good ones.
- A new admin route needs the service router (`src/alerting/http/server.ts`) AND the nginx regex in both configs.

## Host collector, explorer and fail2ban (ADR-276)

- The network, container, host and fail2ban watchers read `docker.json`, `network.json`, `fail2ban.json`, `host.json` and
  `fail2ban-events.jsonl` from `WATCHDOG_HOST_COLLECTOR_DIR` (default `/host-collector`, read-only), written by the root
  `claw-watchdog-collector.service` (`infra/host/`). Never add the docker socket or a host tool to this container. A stale or missing
  snapshot is an idle reason (`host-collector-stale` / `host-collector-missing`), never "all fine".
- fail2ban acts, this service records: a ban or unban is an event (`fail2ban-ban` / `fail2ban-unban`, domain `network`) plus an actions
  row (`actionSource: 'fail2ban'`). Its only own ban is the ADR-282 block above.
- Severity classes (low, medium, high, critical) are derived by `src/explorer/classify-severity.ts` and mirrored in
  `severity-expression.ts`; change both together, the parity test fails otherwise. Search is Mongo-powered (no Elasticsearch).
- Database watchers use read-only identities (`WATCHDOG_POSTGRES_URL`, `WATCHDOG_REDIS_URL`, `WATCHDOG_MONGO_TARGETS_URL`); the MCP
  watcher polls `WATCHDOG_MCP_FEED_URL` (plugin-service, metadata only). Heartbeat domains are twelve: the ten dashboard domains plus
  `fail2ban` and `host`.
- Admin-route exemption (`WATCHDOG_ADMIN_ROUTE_EXEMPT_PREFIXES`) applies to a 401 only, on a path-segment boundary, never to a path with
  dot segments, doubled or encoded slashes or backslashes.
- Text a user types reaches the logs and the database views the watchers read (sudo TTY, PWD and arguments, Postgres literals). A line naming `/etc/sudoers` is an edit unless the program is a pure reader at its system path (`cat`, `grep`, `head`, `ls`, `sha256sum`, `stat`, `tail`, `wc`), the line is not ambiguous and it sets no `ENV=` or `CHROOT=`. The sudo parser takes the first `; COMMAND=`, searches the whole line for `/etc/sudoers` and flags a repeated `COMMAND=` or `; USER=` (`auth-sudo-ambiguous-line`, and it never narrows the sudoers and root-shell checks: every `COMMAND=` field is checked, and the evidence says `ambiguous`); the query shape redacts plain, `E''` (only when the E is a token of its own) and dollar-quoted strings and everything after an unclosed quote.
- The ssh and host login baselines fail toward alert: a baseline that cannot be loaded is empty (every new source alerts), never a first run that learns silently. Auth dedupe keys carry the command or target, and the failure counters evict expired and fewest-failure entries first and never an account one failure short of the threshold (the map is hard-capped at five times its size; among equals the youngest entry goes first, so a flood of fresh fake names loses to older real counters), so forged lines or a flood of fake usernames cannot silence or reset a real finding. Forged `logger -t sshd` lines can still pre-learn a source (the plain-text log has no trusted origin): a local-shell risk recorded in ADR-276.
- The Postgres client in `src/watchers/db-postgres/pg-wire.ts` speaks scram-sha-256 only: md5 and cleartext password methods are refused (CodeQL flagged the md5 hash), so a server must use `scram-sha-256` in `pg_hba.conf` (every ClawAI Postgres does). A connect that times out is destroyed with no 'error' event, so `connect()` also settles on 'close'; without that one hung connect froze the per-target statement chain and silenced the watcher (2026-12-17). The fail2ban events tailer treats a changed file birth time like a changed inode, so a deleted and recreated file that reuses its inode is still read from the start.

## Operations (ADR-284)

- `src/operations/`: outside check, exploit watch, deployment markers, posture score, on-call data, CEF/OCSF. All read-only.
  Reasons and limits: [ADR-284](../../docs/13-adr/adr-284-watchdog-looks-from-outside-and-says-what-needs-action.md).
- The outside check targets only the first `WATCHDOG_MONITORED_DOMAINS` entry. Never take a host from a request or the database.
- A new CVE in `PROBE_FAMILY_RULES` needs an entry in `operations/cve-watch/advisories.constants.ts` (a test fails without it).
- A new scheduled job goes in `operations/job-status.ts`, or the watcher status cannot say it stopped.
- `tools/security/attack-replay.mjs` sends attack shapes to loopback only. Never add a flag that allows another target.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape (`src/ai-alerts/model-catalog.ts`). Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).
