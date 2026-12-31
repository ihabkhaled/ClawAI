# Nginx Configuration Reference

## Overview

Nginx runs as a reverse proxy on port 4000, routing all API requests from the frontend to the appropriate backend service. It handles DNS resolution, timeout management, security headers, and SSE (Server-Sent Events) streaming support.

**Container**: `claw-nginx` (nginx:alpine)
**Host ports**: 443 (HTTPS), 4000 → 80, and in prod also 80 → 80

The configuration is split across these mounts, all read-only:

| File                                           | Mounted at                           | Holds                                                                       |
| ---------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------- |
| `infra/nginx/nginx.conf`                       | `/etc/nginx/nginx.conf`              | `http{}` settings, the port-80 block, the default (mkcert) TLS server block |
| `infra/nginx/locations.conf`                   | `/etc/nginx/claw/locations.conf`     | **every** `location` — the routing table below                              |
| `infra/nginx/public-tls/*.conf`                | `/etc/nginx/claw/public-tls/`        | generated Let's Encrypt server blocks (gitignored; empty on a laptop)       |
| `infra/nginx/verified-crawlers/` (a DIRECTORY) | `/etc/nginx/claw/verified-crawlers/` | `ranges.conf`: the generated Google/Bing/... IP ranges (ADR-232)            |

The routing table is a separate file because a production server serves the same
routes under two certificates — mkcert internally, Let's Encrypt for the public
domain — and each TLS server block `include`s it. Duplicating ~52 `location`
blocks per certificate guarantees the copies drift, and a drifted route is an
outage that reproduces on only one hostname. See
[tls-setup.md](tls-setup.md#public-tls-on-a-real-domain).

---

## Route Mappings

All routes are prefixed with `/api/v1/`. Nginx uses dynamic variables for upstream resolution to survive service restarts without stale DNS.

### Auth Service (port 4001)

| Frontend Path     | Backend Destination        | Notes                      |
| ----------------- | -------------------------- | -------------------------- |
| `/api/v1/auth/*`  | `http://auth-service:4001` | Login, refresh, logout, me |
| `/api/v1/users/*` | `http://auth-service:4001` | User CRUD (admin only)     |

### Chat Service (port 4002)

| Frontend Path                  | Backend Destination        | Notes                                                                                                                                                |
| ------------------------------ | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/threads/*`            | `http://chat-service:4002` | Rewritten to `/api/v1/chat-threads/*`                                                                                                                |
| `/api/v1/messages/*`           | `http://chat-service:4002` | Rewritten to `/api/v1/chat-messages/*`                                                                                                               |
| `/api/v1/chat-threads/*`       | `http://chat-service:4002` | Direct path                                                                                                                                          |
| `/api/v1/chat-messages/stream` | `http://chat-service:4002` | SSE endpoint (special config)                                                                                                                        |
| `/api/v1/chat-messages/*`      | `http://chat-service:4002` | Message CRUD, feedback, regenerate                                                                                                                   |
| `/api/v1/admin/chat/*`         | `http://chat-service:4002` | Admin settings registry (`/api/v1/admin/chat/tunable-settings`, ADR-298); a longer prefix than the generic `/api/v1/admin` that goes to auth-service |

**Important**: The `/api/v1/chat-messages/stream` location must be defined BEFORE the general `/api/v1/chat-messages` location to ensure Nginx matches the more specific SSE route first.

### Connector Service (port 4003)

| Frontend Path          | Backend Destination             | Notes                      |
| ---------------------- | ------------------------------- | -------------------------- |
| `/api/v1/connectors/*` | `http://connector-service:4003` | Connector CRUD, test, sync |
| `/api/v1/models/*`     | `http://connector-service:4003` | Model listing              |

### Routing Service (port 4004)

| Frontend Path       | Backend Destination           | Notes                         |
| ------------------- | ----------------------------- | ----------------------------- |
| `/api/v1/routing/*` | `http://routing-service:4004` | Policies, decisions, evaluate |

### Memory Service (port 4005)

| Frontend Path             | Backend Destination          | Notes                                  |
| ------------------------- | ---------------------------- | -------------------------------------- |
| `/api/v1/memory/*`        | `http://memory-service:4005` | Rewritten to `/api/v1/memories/*`      |
| `/api/v1/context/*`       | `http://memory-service:4005` | Rewritten to `/api/v1/context-packs/*` |
| `/api/v1/memories/*`      | `http://memory-service:4005` | Direct path                            |
| `/api/v1/context-packs/*` | `http://memory-service:4005` | Direct path                            |

### File Service (port 4006)

| Frontend Path                          | Backend Destination        | Notes                                                                                                          |
| -------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `/api/v1/files/*`                      | `http://file-service:4006` | Upload, list, chunks                                                                                           |
| `/api/v1/files/admin/tunable-settings` | `http://file-service:4006` | Admin settings registry (rule 76). Inside the `/api/v1/files` prefix above, so it needs no location of its own |

### Audit Service (port 4007)

| Frontend Path      | Backend Destination         | Notes             |
| ------------------ | --------------------------- | ----------------- |
| `/api/v1/audits/*` | `http://audit-service:4007` | Audit log queries |
| `/api/v1/usage/*`  | `http://audit-service:4007` | Usage statistics  |

### Ollama Service (port 4008)

| Frontend Path      | Backend Destination          | Notes                            |
| ------------------ | ---------------------------- | -------------------------------- |
| `/api/v1/ollama/*` | `http://ollama-service:4008` | Model management, pull, generate |

### Health Service (port 4009)

| Frontend Path    | Backend Destination          | Notes             |
| ---------------- | ---------------------------- | ----------------- |
| `/api/v1/health` | `http://health-service:4009` | Aggregated health |

### Grafana (port 3000, never published directly)

| Frontend Path | Backend Destination   | Notes                                                                                          |
| ------------- | --------------------- | ---------------------------------------------------------------------------------------------- |
| `/grafana/*`  | `http://grafana:3000` | Behind `auth_request` → `POST /api/v1/auth/grafana-access/verify` (auth-service). See ADR-115. |

### Client Logs Service (port 4010)

| Frontend Path           | Backend Destination               | Notes                  |
| ----------------------- | --------------------------------- | ---------------------- |
| `/api/v1/client-logs/*` | `http://client-logs-service:4010` | Frontend log ingestion |

### Server Logs Service (port 4011)

| Frontend Path           | Backend Destination               | Notes              |
| ----------------------- | --------------------------------- | ------------------ |
| `/api/v1/server-logs/*` | `http://server-logs-service:4011` | Backend log viewer |

### Image Service (port 4012)

| Frontend Path            | Backend Destination          | Notes                                                                                                                 |
| ------------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/images`         | `http://image-service:4012`  | Image generation requests                                                                                             |
| `/api/v1/images/*`       | `http://image-service:4012`  | SSE endpoint (special config)                                                                                         |
| `/api/v1/videos`         | `http://image-service:4012`  | Video generation poll/retry/cancel (ADR-137)                                                                          |
| `/api/v1/audio`          | `http://image-service:4012`  | Audio generation poll/retry/cancel                                                                                    |
| `/api/v1/video-projects` | `https://image-service:4012` | Chat video card: read, start, stop, retry (2026-12-24). `/api/v1/internal/video-projects` is never routed (404 block) |
| `/api/v1/admin/media`    | `https://image-service:4012` | Media settings registry (tunable-settings, rule 76); longer than the generic `/api/v1/admin`                          |

### Threads Service (port 4019)

| Frontend Path                  | Backend Destination            | Notes                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/thread-publications*` | `https://threads-service:4019` | Public Thread publications; the legacy `/api/v1/threads` alias stays on chat                                                                                                                                                 |
| `/api/v1/admin/threads/*`      | `https://threads-service:4019` | Admin settings registry (`/api/v1/admin/threads/tunable-settings`, ADR-300); a longer prefix than the generic `/api/v1/admin` that goes to auth-service. Body cap 256k and the same rate-limit zones as `/api/v1/admin/chat` |

### Thread Generation Service (port 4020)

| Frontend Path                       | Backend Destination                      | Notes                                                                                                                                                                                                       |
| ----------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/admin/thread-generation/*` | `https://thread-generation-service:4020` | Admin settings registry (`/api/v1/admin/thread-generation/tunable-settings`, ADR-300); the only public route of this service. Body cap 256k. The distributed template reads `CLAW_THREAD_GENERATION_ORIGIN` |

### Research Service (port 4016)

| Frontend Path              | Backend Destination             | Notes                                                                                                                                                                                                   |
| -------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/admin/research/*` | `https://research-service:4016` | Admin settings registry (`/api/v1/admin/research/tunable-settings`, ADR-300); a longer prefix than the generic `/api/v1/admin`. Body cap 256k. The public research routes stay under `/api/v1/research` |

`GET /api/v1/metrics` of these four services and file-service has no nginx route: Prometheus scrapes it on the internal network.

### Plugin Service (port 4021)

| Frontend Path       | Backend Destination           | Notes                                                                                                          |
| ------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `/api/v1/plugins/*` | `https://plugin-service:4021` | Catalog, installs, consent, credentials, admin. `/api/v1/internal/*` is never routed (closed by the 404 block) |

### Live Service (port 4022)

| Frontend Path                      | Backend Destination         | Notes                                                                                                     |
| ---------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------- |
| `/api/v1/live/sessions/:id/stream` | `https://live-service:4022` | Server-Sent Events: regex location, `proxy_buffering off`, 86400 s read timeout, placed before the prefix |
| `/api/v1/live/streams/:id/hls/*`   | `https://live-service:4022` | Same-origin HLS proxy: regex location, `proxy_buffering off`                                              |
| `/api/v1/live/*`                   | `https://live-service:4022` | Sessions, history, usage, admin. `/api/v1/internal/*` is never routed (closed by the 404 block)           |

### Incident Service (port 4024)

| Frontend Path         | Backend Destination             | Notes                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/incidents/*` | `https://incident-service:4024` | Reports, installation keys, own data, admin. `client_max_body_size 256k`, `client_body_timeout 10s`, `limit_req zone=incident_ingest` (60 a minute per address, burst 30), `limit_conn incident_conn 10`. A 502 while the service is switched off (`CLAW_INCIDENT_SERVICE`) |

### Highlight Studio (live-service, port 4022)

live-service's Highlight worker gateway (`/api/v1/internal/highlight-worker/`, ADR-237) is never routed: both edge
configs answer 404 for `/api/v1/internal/` (the distributed template gained that block on 2026-11-30), proven against
real nginx in `tools/__tests__/nginx-edge-docker.test.mjs` for dot segments, encoded and doubled slashes.

The production `highlight-worker` container (same image) has no route: everything below reaches the API
container, `live-service`.

| Frontend Path                                  | Backend Destination         | Notes                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/highlights/jobs/:id/stream`           | `https://live-service:4022` | Job progress as Server-Sent Events: regex location, `proxy_buffering off`, 86400 s read timeout, headers restated, placed before the prefix                                                                                                                                                                                                                                                                                         |
| `/api/v1/highlights/media/:token`              | `https://live-service:4022` | Clip and thumbnail media. The token is a short-lived bearer credential IN THE PATH. GET/HEAD only (`limit_except GET`, others 403), unbuffered, `Range`/`If-Range` forwarded (206), 300 s read timeout, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, every security header restated, access log `claw_media` (fixed path), error log `crit` only, own 429 (`@claw_429_media`, same fixed path)                        |
| `/api/v1/highlights/plans`                     | `https://live-service:4022` | The public plan limits (ADR-256): exact-match location (`location =`), before the prefix. GET/HEAD only, `Cache-Control: public, max-age=30` on successful answers only (no `always`, so a 503 is never cached), every security header restated, upstream copies hidden. Limits only, no price. The service also caches 30 s and throttles per address                                                                              |
| `/api/v1/highlights/uploads/:id/chunks/:index` | `https://live-service:4022` | A video-file upload chunk (ADR-254, ADR-259): regex location, POST only (`limit_except POST`), a raw body of at most 4 MiB (`client_max_body_size 4m`, equal to the service's `raw` limit), 120 s read timeout, placed before the prefix. The assembled file is checked in the isolated worker (sniff, ClamAV, ffprobe) before any decoder reads it ([rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)) |
| `/api/v1/highlights/*`                         | `https://live-service:4022` | Config, probes, estimates, jobs, clips, publications, YouTube, admin. `client_max_body_size 256k` (small JSON, including the JSON of the upload routes; above the service's own 100 KB)                                                                                                                                                                                                                                             |

**The YouTube and TikTok OAuth callbacks (frontend pages).** Google or TikTok redirects the browser to
`/highlights/{youtube,tiktok}/callback?code=...&state=...`, and the frontend answers a 308 to the locale-prefixed path with
the query kept. `location ~* "^(?:/[a-z]{2})?/highlights/(?:youtube|tiktok)/callback"` (both configs) takes every spelling: no
prefix, all 13 locales, any case, a trailing slash. It writes `log_format claw_oauth` (the fixed path `/highlights/oauth/callback`, a `"-"`
referer, every other `claw_edge` field in place), sends `Referrer-Policy: no-referrer` (otherwise the
page's own asset and API requests carry the full URL as their Referer), `Cache-Control: no-store`, and logs only
`crit` to the error log. An internal redirect is logged where it ends, so its 429 is `@claw_429_oauth` with the same
format, and it has no maintenance page (a down frontend shows plain 502). The Next dev server skips the route too
(`logging.incomingRequests.ignore` in `next.config.mjs`; a standalone production server logs no requests). Not
covered: a refusal made before a location is chosen (a fake-crawler 403, a scanner-probe 404, a request over the
header buffers) and a plain-HTTP request to port 80; Google redirects only to the registered https address.
Tests: `tools/__tests__/nginx-oauth-callback-log.test.mjs` and the OAuth case in `nginx-edge-docker.test.mjs`.

**The platform sign-in callback (plugin-service API route).** A platform (GitHub, Notion, ...) redirects the browser straight
to `/api/v1/plugins/oauth/callback?code=...&state=...`, so the same protection applies there. `location ^~ /api/v1/plugins/oauth/callback`
(both configs; `^~` and the longer prefix make it win over `/api/v1/plugins`) writes `log_format claw_plugin_oauth`: identical to
`claw_oauth` (same fields in the same order, so the fail2ban filters match) but with the fixed path
`/api/v1/plugins/oauth/callback`, a `"-"` referer and no query. It sends `Referrer-Policy: no-referrer` and `Cache-Control: no-store`,
logs only `crit` to the error log, sets no `proxy_set_header` (the server-level client address and request id are inherited), and
its 429 is `@claw_429_plugin_oauth` with the same format. The plugin service also scrubs the query from its own pino request log
(`scrubRequestLog`, `apps/claw-plugin-service/src/modules/oauth/utilities`); the chat service and the frontend never receive the route.
Same untouched cases as above (a refusal before a location is chosen, plain HTTP on port 80). Tests: the plugin cases in
`tools/__tests__/nginx-oauth-callback-log.test.mjs` and the format list in `nginx-access-log-v2.test.mjs`.

**Why the media route logs differently.** `claw_edge` writes the whole request line, which for media IS the
token. `log_format claw_media` (in `nginx.conf` and the distributed template) writes
`"<method> /api/v1/highlights/media/- <protocol>"`, a `"-"` referer, and every other `claw_edge` field in place,
so the fail2ban filters still match. nginx's error log also quotes the request line (a refused method, an
unreachable upstream, a rate limit), so that location logs only `crit` there; every outcome stays in the access
log with its status. Proven 2026-11-29 in throwaway containers (a forged token appeared 0 times in either log)
and on the dev stack after `nginx -s reload`.

No per-address connection cap was added for media: over HTTP/2 nginx counts each concurrent request as a
connection, and a job page loads up to 30 thumbnails at once. The global `per_ip_conn 100` still applies.

### Never-exposed services (security-watchdog)

**Only the admin API is routed (ADR-274 amendment, 2026-12-06):** one anchored regex `location`, the same in
`locations.conf` and `nginx.distributed.conf.template`, rewrites `/api/v1/admin/watchdog/<path>` to
`/api/admin/watchdog/<path>` on the watchdog (`security-watchdog:4100`, or `$origin_watchdog` when distributed). Plain
http, `client_max_body_size 16k`, the shared per-address budgets. The routed paths are exactly:

- `alerts`, `alerts/search`, `alerts/<id>`, `alerts/<id>/ack`
- `alerts/<id>/notes`, `alerts/<id>/snooze`, `alerts/<id>/resolve`, `alerts/<id>/triage`, `alerts-bulk-ack`
- `suppressions`, `suppressions/<id>/revoke`, `false-positives`
- `heartbeats`, `heartbeats/history`, `events`, `insights`, `actions`, `actions/search`, `export`
- `dashboard`, `addresses/<ip>`
- `signals` ([ADR-283](../13-adr/adr-283-watchdog-sets-traps-and-watches-sign-ins-secrets-bots-and-outbound-traffic.md))
- `row-flagging`, `row-flagging/settings` ([ADR-285](../13-adr/adr-285-watchdog-guards-itself-and-publishes-only-ok-or-not-ok.md))

The service checks the admin JWT and the live session itself and answers 401/403 to anyone else. A new endpoint is not
reachable until it is added to the regex in both files. `tools/__tests__/watchdog-admin-route-only.test.mjs` guards this
and fails on a published port.

One more path is public ([ADR-285](../13-adr/adr-285-watchdog-guards-itself-and-publishes-only-ok-or-not-ok.md)):
`location = /api/v1/watchdog-check` in both files rewrites to `/health/public-check`, which answers only `{"ok":true}`
or `{"ok":false}`. It drops the query string and has its own zone, `watchdog_check` (12 r/m per address, burst 10).

Apart from these, `claw-security-watchdog` has **no route in any nginx config, and must never get one.** A watcher
that reads the host's logs, network and databases would be the most valuable target on the host if it answered the
internet. Its container publishes no host port, and its MongoDB is on the internal docker network only
([ADR-274](../13-adr/adr-274-security-watchdog-service-exists.md)). `GET /health/heartbeat`, which names the watchers,
stays internal.

---

## Decoy traps (ADR-283)

Both configs answer a few addresses nothing real links to, so the watchdog can treat a request for one as hostile:

| Path                                                                                        | Answer                                                      |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `/administrator/login`, `/admin-console/login`, `/clawai-admin/login`                       | 200, static form with unnamed inputs, `noindex`, `no-store` |
| `/backup/env.txt`, `/config/secrets.env`, `/internal/credentials.txt`, `/clawai-backup.env` | 403                                                         |

Nothing behind them is real. Never add one to `robots.txt`, a sitemap or a link. The same list is in
`apps/claw-security-watchdog/src/signals/decoy/decoy-paths.constants.ts`; change both
([ADR-283](../13-adr/adr-283-watchdog-sets-traps-and-watches-sign-ins-secrets-bots-and-outbound-traffic.md)).

---

## SSE (Server-Sent Events) Configuration

Two endpoints use SSE for real-time streaming: chat message streaming and image generation progress.

### Chat Message Streaming

```nginx
location /api/v1/chat-messages/stream {
    set $chat_backend http://chat-service:4002;
    proxy_pass $chat_backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_read_timeout 86400;
    proxy_buffering off;
    proxy_cache off;
}
```

### Thread generation progress stream (ADR-201)

```nginx
location ~ ^/api/v1/thread-publications/[^/]+/generation-progress/stream$ {
    set $threads_stream_backend https://threads-service:4019;
    proxy_pass $threads_stream_backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_read_timeout 86400;
    proxy_buffering off;
    proxy_cache off;
}
```

A regex location, so it beats the plain `/api/v1/thread-publications` prefix. It exists in `infra/nginx/locations.conf` and in `infra/nginx/nginx.distributed.conf.template` (restate the client-address headers as in the chat stream block). The dev and production nginx bind-mount single config files, so after editing either one RESTART the nginx container; a reload keeps serving the old inode.

### Image Generation SSE

```nginx
location /api/v1/images/ {
    set $image_backend http://image-service:4012;
    proxy_pass $image_backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_read_timeout 86400;
    proxy_buffering off;
    proxy_cache off;
}
```

### SSE Configuration Explained

| Directive                     | Value   | Purpose                                                                   |
| ----------------------------- | ------- | ------------------------------------------------------------------------- |
| `proxy_http_version`          | `1.1`   | Required for persistent connections (HTTP/1.0 closes after each response) |
| `proxy_set_header Connection` | `""`    | Removes the `Connection: close` header to keep the connection open        |
| `proxy_read_timeout`          | `86400` | 24-hour timeout to prevent Nginx from closing long-lived SSE connections  |
| `proxy_buffering`             | `off`   | Disables response buffering so events are sent to the client immediately  |
| `proxy_cache`                 | `off`   | Disables caching of SSE responses                                         |

---

## Timeout Settings

```nginx
proxy_connect_timeout 10s;   # Time to establish connection to upstream
proxy_send_timeout    60s;   # Time to send request to upstream
proxy_read_timeout    60s;   # Time to read response from upstream (overridden for SSE)
```

These apply to all non-SSE routes. SSE endpoints override `proxy_read_timeout` to 86400s (24 hours).

**Chat surfaces outlast the file look.** Compare, Consensus, Escalation and the labs ask whether a message wants a file
before they answer (at most 55 s). Their locations read for 60 s or more, checked by
`tools/__tests__/nginx-surface-file-timeouts.test.mjs`. The file itself is made after the answer.

**Scan-backed routes outlast the scanner.** file-service waits up to 90 s for a restarting ClamAV
(`CLAMAV_SCAN_DEADLINE_MS`) before it answers `503 ANTIVIRUS_UNAVAILABLE`; the 60 s default would turn that into a `504`.
Every route whose request waits on the scan therefore reads longer than 100 s, in both edge files: `/api/v1/files` (150 s
here, 300 s in the distributed template), `/api/v1/artifacts` (same, plus `client_body_timeout 120s`), `/api/v1/plugins`
(import scans the archive), `/api/v1/workspace/actions` (a Drive, OneDrive or SharePoint upload draft or edit is scanned
before it is stored) and the regex location for `POST /api/v1/workspace/chains/:id/run` and
`.../chains/:id/runs/:runId/resume` (150 s here, 300 s in the distributed template). Those two answer within
`CHAIN_RUN_RESPONSE_WAIT_MS` (20 s): a chain of up to 20 sequential steps that is still going answers `RUNNING` and
finishes on its own, so its length cannot cause a `504`; a scanner outage fails the upload step as `(503)` in the run
record. Action approve and bulk approve execute after the response, and the AI-action approval queue never executes.
The regex location for `POST /api/v1/workspace/deliveries/:id/confirm` reads for 1200 s in both files: it reads the file, scans it and
mails or uploads it in one request, and its one-use id is spent first, so a `504` would make the user send the file twice. The test
below computes the longest case from the highest timeout an admin can set.
`POST /api/v1/files/upload/chunked/:uploadId/complete` has its own regex location: 210 s in `locations.conf`, 300 s
in the distributed template. It assembles, scans and stores the file in one request, clients wait up to 180 s, and only
that answer carries the file id, so an earlier `504` leaves a stored file nobody can delete. The longer read narrows
that window and does not close it: a client that gives up, or a complete that runs past the timeout, still orphans.
Live audio waits at most 15 s, and the Highlight chunk route does not wait: its check runs in the worker afterwards.
`tools/__tests__/nginx-scan-route-timeouts.test.mjs` fails when one of them drops below 100 s.

**The convert worker has no location, on purpose.** nginx is not on its network, and file-service is its only caller. A conversion is part of
a chat turn, so no conversion time limit shows up here.

---

## Request Body Limits

```nginx
client_max_body_size 75m;
```

This allows file uploads up to 75 MB and is the cap for every route that does not set its own: chat takes 1 MiB, Threads 8 MiB, thread generation 16 MiB, files 75 MiB, so none of those locations lowers it. Only routes whose services take tiny JSON have a smaller cap: login, register and bot-check 64k, `/api/v1/auth` and client logs 256k, the payment and billing routes 256k (the admin billing and payment-gateway routes too, in both edge files), feedback 16k, and the contact form `POST /api/contact` 32k (a 5000-character message is up to ~15 KB as CJK) (a Next route handler reads its whole body, so nginx is its cap; an exact-match location with the frontend catch-all's proxy settings restated). The same test fails when a cap in `locations.conf` differs from, or is missing in, `nginx.distributed.conf.template`. If you need larger uploads, increase the global value and restart the nginx container.

---

## Frontend response header buffers

Every location that proxies to the frontend (the catch-all `location /`, `= /api/contact` and the YouTube OAuth callback, in
both edge files) sets:

```nginx
proxy_buffer_size 16k;
proxy_buffers 8 16k;
proxy_busy_buffers_size 32k;
```

nginx reads the whole upstream header block into `proxy_buffer_size` (default one page, 4k). The frontend sends about 3.6 KB
before any query (the CSP is 2 KB, the preload `Link` 0.8 KB), and Next.js repeats the query in `x-middleware-rewrite` on a
locale-prefixed path (in `location` and `Refresh` on a redirect). So `/en/pricing?gclid=<440 characters>` answered the 503
maintenance page with `upstream sent too big header while reading response header from upstream` (production, 2026-12-03).
That is Next's own header and its rewrite needs it, so the application cannot drop it. With 16k a query of about 12,000
characters passes (about 6,000 on a redirect, which repeats it twice); a longer one still fails. A new frontend location
must set the three lines, and a growing CSP or preload list eats the same budget.
`tools/__tests__/nginx-frontend-header-buffers.test.mjs` fails when one is missing; with `CLAW_DOCKER_TESTS=1` it also runs
the real location blocks against a stub that sends production-sized headers. A running stack picks the change up when the
nginx container is recreated.

---

## Security Headers

Applied globally to all responses:

```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header X-XSS-Protection "0" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
```

| Header                   | Value                                      | Purpose                                           |
| ------------------------ | ------------------------------------------ | ------------------------------------------------- |
| `X-Content-Type-Options` | `nosniff`                                  | Prevents MIME type sniffing                       |
| `X-Frame-Options`        | `DENY`                                     | Prevents clickjacking (no iframe embedding)       |
| `X-XSS-Protection`       | `0`                                        | Disables legacy XSS filter (modern CSP preferred) |
| `Referrer-Policy`        | `strict-origin-when-cross-origin`          | Controls referrer information sent with requests  |
| `Permissions-Policy`     | `camera=(), microphone=(), geolocation=()` | Disables access to sensitive browser APIs         |

Additionally, `server_tokens off;` hides the Nginx version from response headers.

---

## Access log fields and the request id

`claw_combined` (in `nginx.conf` and the distributed template) is the usual combined line followed by:

```
rid=$request_id rt=$request_time ust="$upstream_status" uaddr="$upstream_addr"
host="$host" rlen=$request_length probe=$claw_scanner_probe limit=$limit_req_status
crawler=$claw_crawler_claimed verdict=$claw_crawler_verdict
```

| Field          | Meaning                                 |
| -------------- | --------------------------------------- |
| `rid`          | nginx's id for this request             |
| `rt`           | seconds the request took                |
| `ust`, `uaddr` | upstream status and address, if proxied |
| `host`         | Host header asked for                   |
| `rlen`         | request size in bytes                   |
| `probe`        | whether the scanner-probe rule matched  |
| `limit`        | what the rate limit did                 |

`claw_media`, `claw_oauth` and `claw_plugin_oauth` carry the same new fields. **Add a new field before `crawler=`**: the fail2ban filters
anchor on the end of the line. The security watchdog reads both old and new lines.

nginx also sends `X-Request-ID $request_id` to every service (server level, and again in every `location` that sets its
own headers). It replaces any value the client sent. Services log it and echo it, so one `rid` in an access log or a
watchdog alert finds the matching service log lines.

## Proxy Headers

Set on all proxied requests:

```nginx
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Origin $http_origin;
proxy_set_header X-Request-ID $request_id;
```

| Header              | Value                        | Purpose                                      |
| ------------------- | ---------------------------- | -------------------------------------------- |
| `Host`              | `$host`                      | Preserves the original Host header           |
| `X-Real-IP`         | `$remote_addr`               | Passes the client's real IP to backend       |
| `X-Forwarded-For`   | `$proxy_add_x_forwarded_for` | Appends client IP to the forwarded chain     |
| `X-Forwarded-Proto` | `$scheme`                    | Indicates the original protocol (http/https) |
| `Origin`            | `$http_origin`               | Passes the Origin header for CORS handling   |
| `X-Request-ID`      | `$request_id`                | One id across the edge log and service logs  |

`CF-IPCountry`, `CF-Connecting-IP` and `True-Client-IP` are blanked next to them,
so a client cannot pass one off as something the edge produced.

### X-Real-IP is the throttler key — restate it in every block that sets headers

Every service's global throttler counts anonymous traffic by `X-Real-IP`
(`buildThrottlerOptions` in `@claw/shared-auth`; rule:
[`rules/08-security-rules.md`](../../rules/08-security-rules.md) §Rate limiting).
nginx overwrites it with `$remote_addr`, so a client cannot choose its own key.
`X-Forwarded-For` is never used as a key: nginx appends to it, and its left-most
entry is client-controlled.

**A `location` that declares any `proxy_set_header` (an SSE `Connection ""`, a
webhook `Content-Type`, the frontend `Upgrade`) inherits NONE of the server-level
headers.** Until 2026-10-02 the chat/agent/image/file-generation streams, the
llama.cpp inference and pull-progress routes, the payment webhooks, the Grafana
auth subrequest and the frontend catch-all all dropped `X-Real-IP`, so every
visitor of those routes landed in one bucket. Each now restates the shared set;
the frontend block restates only the client-address ones, to leave the Host the
Next.js server sees unchanged. `tools/__tests__/nginx-real-ip-restated.test.mjs`
fails on any block that sets headers without `X-Real-IP $remote_addr`, in both
`locations.conf` and `nginx.distributed.conf.template`.

Verify live (forged headers must not move the counter, a second real client must
start its own):

```bash
curl -sk -D - -o /dev/null -H 'X-Real-IP: 1.1.1.1' https://claw.local/api/v1/health | grep -i ratelimit-remaining
curl -sk -D - -o /dev/null -H 'X-Real-IP: 2.2.2.2' https://claw.local/api/v1/health | grep -i ratelimit-remaining   # one lower
MSYS_NO_PATHCONV=1 docker exec claw-nginx curl -sk -D - -o /dev/null -H 'Host: claw.local' https://127.0.0.1/api/v1/health | grep -i ratelimit-remaining  # fresh bucket
```

A call carrying the inter-service `Service` token gets no `X-RateLimit-*` headers:
it skips the throttler.

---

## Sign-in / sign-up flood brake (`auth_routes`, rules/58)

```nginx
map $request_method $auth_post_key { default ""; POST $binary_remote_addr; }
limit_req_zone $auth_post_key zone=auth_routes:10m rate=60r/m;
# location /api/v1/auth  and  location /api/v1/agent/auth/
limit_req zone=auth_routes burst=30 nodelay;
```

- **POST only.** An empty key is not counted, so `GET /auth/me` on every page load
  never spends it.
- **A backstop, not the limit.** The real per-route budgets (login 10 / 15 min per
  IP + address, register 5 / h per IP, ...) live in auth-service and agent-service
  ([rules/58](../../rules/58-auth-route-rate-limits.md), ADR-147). This zone is what
  still limits these routes when Redis is down and the services fail open.
- An nginx 429 has no `code` in its body and no service log line; a service 429 has
  `code: RATE_LIMITED` and `Retry-After`. Runbook:
  [runbook-auth-rate-limits.md](../11-runbooks/runbook-auth-rate-limits.md).
- Same zone, same location, in `nginx.distributed.conf.template`.
- **Tighter edge budgets since the 2026-11-27 sign-up farm** (both templates):
  `auth_signup` 2/min burst 3 on `= /api/v1/auth/register`, `auth_login` 12/min burst 10 on `= /api/v1/auth/login`,
  `auth_bot_check` 20/min burst 10 on `= /api/v1/auth/bot-check/challenge`, `client_logs` 60/min burst 30 on
  `/api/v1/client-logs`, and `limit_conn per_ip_conn 100` (concurrent connections per address, every route).
  Exact-match locations keep `auth_routes` too. fail2ban bans repeat offenders on the host
  ([runbook-production-host-hardening.md](../11-runbooks/runbook-production-host-hardening.md), rules/68).

---

## Edge policy: verified crawlers, smart limits, scanner 404s, TLS (ADR-232)

One block in `nginx.conf` (`# BEGIN claw-edge-policy`, the same bytes in `nginx.distributed.conf.template`; a test fails when
they drift) plus the server-level lines at the top of `locations.conf`. Tune the numbers in that block only.

### Who is a crawler: proof, not claims

A `User-Agent` proves nothing. nginx keeps two facts apart and derives a verdict:

1. `$claw_crawler_claimed`: which crawler the User-Agent CLAIMS, only for operators that publish IP ranges.
2. `$claw_crawler_ip_owner`: a `geo` lookup of `$remote_addr` in `verified-crawlers/ranges.conf`, generated from the
   operators' own range files by `node tools/crawlers/update-verified-crawler-ranges.mjs`.
3. `$claw_crawler_verdict`, the last field of every access-log line:

| Verdict     | Meaning                                                                        | What happens                                                |
| ----------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `none`      | claims no listed crawler (every person, every unlisted bot)                    | the general budget                                          |
| `verified`  | claims a crawler and the address is in THAT operator's published ranges        | the `claw_crawler` budget; never banned for days            |
| `fake`      | claims a listed crawler from an address outside its ranges                     | `403`; fail2ban `claw-nginx-fakebot` bans the address 24 h  |
| `unchecked` | claims one, but the source is a private or Docker address (IPv6 behind Docker) | treated as an ordinary visitor; never refused, never banned |

Range sources, fetched and parsed on 2026-11-28 (all 15 files worked): Google googlebot, special-crawlers,
user-triggered-fetchers, user-triggered-fetchers-google; Bing bingbot; Apple applebot; DuckDuckGo duckduckbot; OpenAI gptbot,
searchbot, chatgpt-user; Perplexity perplexitybot, perplexity-user; Mistral mistralai-user; Common Crawl ccbot; Ahrefs
crawler-ip-ranges (`tools/crawlers/crawler-sources.mjs` holds the URLs). **Not verified by range, so never refused for
their claim:** Yandex, Baidu, PetalBot, Seznam, Naver (reverse DNS only), Amazonbot (its list is an HTML page), Meta, Slack,
X, LinkedIn, Anthropic ClaudeBot (nothing published). Adding an operator is one entry in `crawler-sources.mjs` and one
User-Agent pattern in the map; `tools/__tests__/nginx-edge-policy.test.mjs` fails if the two lists differ.

`ranges.conf` is mounted as a DIRECTORY (`${NGINX_CRAWLER_RANGES_DIR:-../infra/nginx/verified-crawlers}`) in every compose file that
runs nginx, because a single-file bind mount keeps the old inode when the file is replaced. The updater refuses an empty file,
a source that lost more than half of its prefixes, and any malformed, too-broad or private range, and keeps that source's
previous copy. The nightly refresh is [runbook section 7](../11-runbooks/runbook-production-host-hardening.md).

### Rate-limit zones (audited 2026-11-28)

| Zone                                            | Key                                       | Rate / burst                       | Where                                                  | Why                                                                                                                             |
| ----------------------------------------------- | ----------------------------------------- | ---------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `claw_general` (new)                            | address; none for private/static/verified | 30 r/s, burst 400                  | every location (repeated where a location has its own) | the missing brake on GET floods; a page load is dozens of requests, never 400 at once                                           |
| `claw_static` (new)                             | address, static assets only               | 100 r/s, burst 1000                | server level                                           | a page of assets never spends the dynamic budget; a missing asset is an expensive 404                                           |
| `claw_crawler` (new)                            | address of a VERIFIED crawler             | 15 r/s, burst 150                  | every location                                         | generous, not unlimited; 429 + `Retry-After: 120`                                                                               |
| `auth_routes`                                   | address, POST only                        | 60 r/m, burst 30                   | `/api/v1/auth`, `/api/v1/agent/auth/`                  | unchanged (rules/58)                                                                                                            |
| `auth_signup` / `auth_login` / `auth_bot_check` | address, POST only                        | 2 r/m b3 / 12 r/m b10 / 20 r/m b10 | register, login, bot-check                             | unchanged (incident 2026-11-27)                                                                                                 |
| `agent_api`                                     | address                                   | 300 r/m, burst 100                 | `/api/v1/agent`                                        | unchanged (ADR-230)                                                                                                             |
| `client_logs`                                   | address, POST only                        | 60 r/m, burst 30                   | `/api/v1/client-logs`                                  | unchanged                                                                                                                       |
| `payment_writes` / `payment_webhooks`           | address                                   | 20 r/m / 120 r/m                   | billing, payments, webhooks                            | unchanged                                                                                                                       |
| `display_currency` / `public_feedback`          | address                                   | 120 r/m / 20 r/m                   | display-currency, anonymous feedback                   | unchanged                                                                                                                       |
| `chat_send` (new, 2026-12-05)                   | address, unconditionally — never exempted | 90 r/m, burst 400                  | `/api/v1/chat-messages` (exact)                        | pentest finding: `claw_general` exempts private sources, so a chat-send flood from a LAN/Docker-proxied address was unthrottled |
| `chat_thread_search` (new, 2026-12-05)          | address, unconditionally — never exempted | 180 r/m, burst 400                 | `/api/v1/chat-messages/thread/:id/search` (regex)      | same gap, in-thread search                                                                                                      |
| `research_deep_jobs` (new, 2026-12-05)          | address, unconditionally — never exempted | 10 r/m, burst 150                  | `/api/v1/research/deep/jobs` (exact)                   | same gap, on the most expensive endpoint of the three                                                                           |
| `research_deep_share` (new, 2026-12-31)         | address                                   | 60 r/m, burst 20                   | `/api/v1/research/deep/shared` (public share read)     | known to the watchdog rate-limit budgets                                                                                        |
| `per_ip_conn`                                   | address                                   | 100 concurrent connections         | every route                                            | unchanged                                                                                                                       |

`/api/v1/research/deep/admin*` (regex, case-insensitive) takes a 64k body instead of the 75m default and keeps
`claw_general` and `claw_crawler`; who may call it is decided by the service.

These three new zones key on `$binary_remote_addr` directly — they do **not** inherit `claw_general`'s
private-address exemption, because the exemption exists for ordinary page-load traffic, and these three
routes are exactly the ones a same-network or Docker-proxied attacker could flood without it. See
[dos-resilience-controls.md](../11-runbooks/dos-resilience-controls.md).

Nginx's per-zone limits above cap request _rate_; they do not cap concurrent in-flight AI generation
calls per user, since a slow upstream response doesn't repeat a request. That cap lives in the app layer
instead: `apps/claw-chat-service`'s `GenerationConcurrencyService` (Redis-backed, default 10 concurrent
generations per user, the admin setting `chat.generationConcurrencyMaxPerUser`, 1 to 50; it replaced the `MAX_CONCURRENT_GENERATIONS_PER_USER` variable) wraps the one chokepoint every
chat surface shares (`ChatExecutionManager.callProvider`/`streamCandidate`), so Compare, Consensus,
Escalation, every lab, and judge/critic are all covered without per-surface wiring (rules/59). Exceeding
it returns `429 CONCURRENCY_LIMIT_EXCEEDED`, never silently queues.

A private, loopback, CGNAT or unique-local source (including every IPv6 visitor behind Docker's proxy) has an EMPTY key: it is
never counted per address, because one bucket for all of them would throttle the whole site. Every nginx-made `429`
(`limit_req`, `limit_conn`) goes through `location @claw_429`: JSON `{"code":"EDGE_RATE_LIMITED"}`, `Retry-After: 10` (120 for a
verified crawler), `Cache-Control: no-store`. A service's own 429 (`code: RATE_LIMITED`, its own `Retry-After`) is never intercepted
(only the frontend location replaces error pages, and it names the 429 page itself). `limit_req_log_level warn` keeps the refusals out
of the error log. SSE routes are one request each and carry no per-chunk limit.

### Scanner probes (`$claw_scanner_probe`)

Dotfiles except `/.well-known/`, path traversal, `*.php`/`asp`/`jsp`, WordPress, Actuator, phpMyAdmin and Vite probes, root-level backup,
key and config files, `docker-compose*`, `package.json`, lock files, `swagger*`, `openapi.*`: `if ($claw_scanner_probe) { return 404; }` at
server level, so a cheap request gets a ~150-byte 404 from nginx instead of a ~470 KB Next.js page. The request is still logged and
`claw-nginx-scan` bans a repeat prober (a verified crawler's lines are ignored). Under `/api/` and `/_next/` a file name is data, so the
backup, config and lock file rules skip those two; the other rules still apply there (`/api/.env` is refused). nginx itself answers `400`
to a path that climbs out of the root.

A probe must be in the **path**, as a **whole path segment**: `/actuator/env`, `/phpmyadmin2/` and `/docker-compose.yml.bak` are refused,
while `/en/blog/actuator-sizing-guide`, `/en/blog/phpmyadmin-alternatives`, `/en/learn/wp-admin-security` and
`/en/learn/docker-compose-guide` are ordinary pages and reach the site. A **query** counts only for real traversal: two steps in a row
(`../../`, raw or encoded), a dot sent encoded and followed by a slash (`%2e%2e%2f`, `.%2e/`, also double-encoded), or one step into
`/etc/passwd`, `/etc/shadow` or `/proc/self`. A search for `../docs`, `%2E%2E` or `%252E` is served. A single step to any other target
(`?file=../secret`) is therefore not refused at the edge. `tools/__tests__/helpers/fail2ban-scan-samples.mjs` lists the attack and
ordinary requests that both nginx and fail2ban are tested against. The watchdog keeps a copy of the map
(`apps/claw-security-watchdog/src/outcome/scanner-probe.constants.ts`): change nginx first, then that list.

The `claw-nginx-scan` fail2ban filter reads requests the same way: probes in the path, a query only for real traversal.
It bans for fewer file names than the edge refuses. The filter is installed on the host by hand, so a change needs a
[reload there](../11-runbooks/runbook-production-host-hardening.md).

### Slow clients, TLS

`client_header_timeout 15s`, `client_body_timeout 30s` (120 s on `/api/v1/files` and `/api/v1/artifacts`), `send_timeout 30s`, `keepalive_timeout 30s`,
`reset_timedout_connection on`, `client_header_buffer_size 4k`, `large_client_header_buffers 4 16k`, `worker_processes auto`, 4096
connections. A stream that is silent for longer than 30 s survives (proven with a 36 s silence). TLS 1.2 is limited to
`ECDHE-{ECDSA,RSA}-{AES128-GCM-SHA256,AES256-GCM-SHA384,CHACHA20-POLY1305}`: no CBC, no RSA key exchange; TLS 1.3 is unchanged.

### Proving a change

```bash
# the config parses (the throwaway-container test also drives requests, TLS and a streaming route)
CLAW_DOCKER_TESTS=1 node --test tools/__tests__/nginx-edge-docker.test.mjs tools/__tests__/fail2ban-docker.test.mjs
node --test tools/__tests__/nginx-edge-policy.test.mjs tools/__tests__/crawler-ranges.test.mjs   # no Docker needed
```

## DNS Resolution

```nginx
resolver 127.0.0.11 valid=5s ipv6=off;
resolver_timeout 3s;
```

- `127.0.0.11` is Docker's embedded DNS server
- `valid=5s` means DNS results are cached for 5 seconds, then re-resolved
- `ipv6=off` disables IPv6 resolution (not needed in the bridge network)
- `resolver_timeout 3s` sets the maximum time for a DNS query

This configuration allows Nginx to survive service restarts. When a service container is recreated, its IP address changes. The 5-second TTL ensures Nginx picks up the new IP quickly.

### Why Variables Are Used

Each location block uses a variable for the upstream:

```nginx
location /api/v1/auth {
    set $auth_backend http://auth-service:4001;
    proxy_pass $auth_backend;
}
```

This is required for dynamic DNS resolution. If the URL were passed directly to `proxy_pass` without a variable, Nginx would resolve the hostname at startup only and cache it indefinitely, causing failures when containers restart.

---

## URL Rewriting

Some frontend paths differ from backend API paths. Nginx rewrites these:

| Frontend Path        | Rewritten To              | Service        |
| -------------------- | ------------------------- | -------------- |
| `/api/v1/threads/*`  | `/api/v1/chat-threads/*`  | chat-service   |
| `/api/v1/messages/*` | `/api/v1/chat-messages/*` | chat-service   |
| `/api/v1/memory/*`   | `/api/v1/memories/*`      | memory-service |
| `/api/v1/context/*`  | `/api/v1/context-packs/*` | memory-service |

The rewrite uses `break` flag, which means the rewritten URL is processed internally without an external redirect:

```nginx
rewrite ^/api/v1/threads/(.*)$ /api/v1/chat-threads/$1 break;
```

---

## Upstream Definitions

The current configuration does not use `upstream` blocks because each service runs as a single instance. If horizontal scaling is needed, add upstream blocks:

```nginx
upstream chat-backend {
    server chat-service-1:4002;
    server chat-service-2:4002;
    server chat-service-3:4002;
}
```

Then replace `proxy_pass $chat_backend;` with `proxy_pass http://chat-backend;`.

---

## Nginx Dependencies

Nginx waits for ALL backend services to be healthy before starting:

```yaml
depends_on:
  auth-service: { condition: service_healthy }
  chat-service: { condition: service_healthy }
  connector-service: { condition: service_healthy }
  routing-service: { condition: service_healthy }
  memory-service: { condition: service_healthy }
  file-service: { condition: service_healthy }
  audit-service: { condition: service_healthy }
  ollama-service: { condition: service_healthy }
  client-logs-service: { condition: service_healthy }
  server-logs-service: { condition: service_healthy }
  health-service: { condition: service_healthy }
```

This means Nginx is the last infrastructure component to start, ensuring all routes are functional when the proxy becomes available.

---

## Modifying the Configuration

1. Edit the right file:
   - **adding or changing a route** → `infra/nginx/locations.conf`. It is
     included by every TLS server block, so the route is served under both the
     mkcert and the Let's Encrypt certificate automatically. Never copy a
     `location` into a server block.
   - **TLS, timeouts, rate-limit zones, security headers** → `infra/nginx/nginx.conf`.
   - **never** hand-edit `infra/nginx/public-tls/*.conf`; it is generated by
     `scripts/install-letsencrypt.sh` and rewritten on every run.
2. Check the config parses before applying it — a bad reload on a running
   server is avoidable:
   ```bash
   docker exec claw-nginx nginx -t
   ```
   Or, before it ever reaches the server, in a throwaway container (`nginx-edge-docker.test.mjs`, see
   "Proving a change" above).
3. Apply it. A reload is graceful and drops no connections:
   ```bash
   docker exec claw-nginx nginx -s reload
   ```
   A **restart** is only needed when the mount set itself changed (a new file
   or a new published port), and that requires a recreate, not a restart:
   `./scripts/claw.sh --prod up`.
4. Verify routes work:
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" https://localhost/api/v1/health
   ```

All three files are mounted read-only (`:ro`), so edits on the host take effect
on the next reload — but a file that was not mounted at container-create time
will not appear by reloading.

> After `nginx -s reload`, old workers keep accepting connections until they
> drain. A check fired immediately afterwards can still be answered by the old
> config; retry for a second or two before concluding a change did not apply.

## X-Content-Type-Options (single header)

`nginx.conf` and `nginx.distributed.conf.template` run `proxy_hide_header
X-Content-Type-Options;` before adding `nosniff`, so the copy services set
themselves (helmet, download and stream controllers, kept for direct access)
does not double up. A location with its own `add_header` stops inheriting the
outer ones, so each such block re-adds `nosniff`. Guarded by
`tools/__tests__/nginx-nosniff-single.test.mjs`.
