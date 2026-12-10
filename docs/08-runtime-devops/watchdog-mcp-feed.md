# Watchdog MCP activity feed

The security watchdog's `mcp` watcher reads MCP activity from claw-plugin-service. Before this feed it reported idle `feed-not-wired`.

## Read path

plugin-service owns the data (`plugin_invocations`, `mcp_servers`). It exposes one read-only route, polled by the watchdog:

`GET /api/v1/internal/plugins/activity-feed?invocationsAfter=&serversAfter=&since=&limit=`

- Auth: `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>` (`ServiceTokenGuard`). Not routed by nginx. `@Public()` only means no user JWT.
- Query is strict: `limit` 1-500 (default 200), `since` ISO time (used only when no cursor is given), cursors `<ISO time>|<row id>`. Anything else is a 400.
- Answer: `{ invocations[], servers[], invocationsCursor, serversCursor }`. Rows are ordered by `(createdAt, id)`; a cursor is the last row the caller already holds.
- Code: `apps/claw-plugin-service/src/modules/activity-feed` (controller, service, repository, DTO, types, utilities, spec).
- No RabbitMQ event was used: plugin-service publishes none yet (`plugin.invoked` is still "not built"), and a table read reuses what exists.

## What the feed never carries

Arguments, argument previews or hashes, results, conversation and message ids, credentials, the server URL path or query, tool schemas, the raw user id. It carries: invocation id, time, server id and name (80 chars max), host only, transport, tool name, risk level, outcome status, error code, duration, a 16-hex SHA-256 digest of the user id; for servers: id, time, name, host, transport, status, auth kind, user digest. MCP servers here are remote streamable-HTTP only, so there is no command field.

## Watcher side (`apps/claw-security-watchdog/src/watchers/mcp`)

- `feed/feed-client.ts`: `HttpMcpActivitySource`. Timeout (`WATCHDOG_MCP_FEED_TIMEOUT_MS`, 5 s), byte cap (`WATCHDOG_MCP_FEED_MAX_BYTES`, 2 MiB, enforced on the declared length and while streaming), `redirect: 'error'`, malformed rows dropped and logged, bad JSON or wrong shape refused. Up to `WATCHDOG_MCP_FEED_MAX_PAGES` (5) pages per poll while pages come back full.
- `feed/cursor-store.ts`: the two cursors persist in Mongo collection `watchdog_mcp_feed_cursor` (one document). Saved after each page, so delivery is at-most-once across a crash. With no stored cursor the first read looks back `WATCHDOG_MCP_FEED_LOOKBACK_MS` (10 min) instead of replaying the table.
- Failure: any read failure throws `McpFeedUnreachableError`; the watcher goes idle with reason `feed-unreachable` and a message that never contains the URL or token. `WATCHDOG_MCP_FEED_URL` or `INTER_SERVICE_AUTH_TOKEN` unset keeps `feed-not-wired`.

## Detectors

| Kind                    | Fires on                                                                                                                              | Severity                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `tool-call-spike`       | more than `WATCHDOG_MCP_SPIKE_THRESHOLD` (60) calls from one server or one user in `..._SPIKE_WINDOW_MS` (60 s)                       | suspicious                                                                     |
| `denied-call-burst`     | more than `WATCHDOG_MCP_DENIED_BURST_THRESHOLD` (10) DENIED/BLOCKED/CONSENT_*/RATE_LIMITED/QUOTA_EXCEEDED/ERROR/TIMEOUT calls in 60 s | suspicious; confirmed-threat when the last is BLOCKED                          |
| `mcp-server-registered` | every new `mcp_servers` row                                                                                                           | info                                                                           |
| `suspicious-mcp-server` | host is link-local, metadata, loopback, private, or `localhost:port`;                                                                 | confirmed-threat (the egress guard refuses these, so a stored one is a bypass) |
|                         | host is a raw public IP, or host or name has shell metacharacters                                                                     | suspicious                                                                     |
|                         | more than `WATCHDOG_MCP_REGISTRATION_BURST_THRESHOLD` (3) registrations by one user in 10 min                                         | suspicious                                                                     |

A `denied-call-burst` carries outcome `refused`, but only when no call in the window ended in ERROR or TIMEOUT (those
may have reached the tool). See [outcome coverage](../04-backend/watchdog-outcome-coverage.md).

A spike or burst fires once per key per window, not once per poll. The older `suspicious-tool-argument` detector stays but is inert on this feed (arguments are never sent). The connection-attempt detectors (`probing`, `unexpected-source`) stay for a future connection-attempt feed.

## Wiring (compose, production `.env`)

Watchdog service environment:

- `WATCHDOG_MCP_FEED_URL=https://plugin-service:4021/api/v1/internal/plugins/activity-feed` (use the same scheme as the other `*_SERVICE_URL` values in that stack).
- `INTER_SERVICE_AUTH_TOKEN`: already set for the watchdog's auth-service calls.
- The watchdog must reach `plugin-service` on the shared network and trust its certificate like it does for auth-service.
- Optional tuning vars are the `WATCHDOG_MCP_*` names above.

Verified on the dev stack: the route answers 200 with the token, 401 without or with a wrong one, 400 for an unknown key, a bad cursor or `limit=0`; the watchdog client read live rows and advanced its cursor.
