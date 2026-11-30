# ADR-238: The web app and the coding agent share one meter, and every record says which app

- Status: Accepted (2026-11-30). Built on the local stack; not deployed.
- Owner request: the VS Code extension and its CLI share one meter with the web app (tokens, requests, limits,
  credit, online status, statistics, observability). "If the user turned on the extension and they are logged in,
  make them online just like the web app."
- Plan and measurements: [shared-meter plan](../implementation/shared-meter-plan.md). QA:
  [M1](../qa-evidence/2026-11-30-shared-meter-m1.md), [M2](../qa-evidence/2026-11-30-shared-meter-m2.md).

## Context

Both apps are the same account on the same services, but the numbers disagreed. A used-up week did not stop the
agent; agent admission added an estimate to the day counter and never settled it; every metered call wrote two usage
rows; agent runs never reached audit usage or tracing; the extension did not show the user online; and no usage row,
event or admin page could say which app had made a request.

## Decision, part 1: one meter (M1)

1. Runtime admission only reads. It refuses with the web's `QUOTA_*` code when any window is used up and writes no
   counter. Real tokens are counted per call, at the one chokepoint.
2. Every Runtime V2 model call passes the same quota gate and output ceiling as a web send, counting calls in flight.
3. One usage row per metered call: the quota record skips its attribution row only when every named credit hold is a
   FINALIZED hold of that user; any doubt keeps the row.
4. A run's first message uses the web's daily message insert; a refusal keeps its code; `run.paused` is final.

## Decision, part 2: one client dimension (M2)

1. **`ClientSurface` = WEB, VSCODE, CLI, UNKNOWN** (`@claw/shared-types`). auth-service stores it on the session
   row from what the client says at sign-in and signs it into the access token (`clientSurface`). Guards copy it; a
   missing or unrecognised value is UNKNOWN. A login that names no client is stored as UNKNOWN, never WEB (it used to
   be WEB). The web app now names itself.
2. **Analytics only.** The client names itself, so the value is never read for a permission, a limit, a plan gate or
   a price. Credit and quota endpoints accept it optionally and drop an unrecognised value instead of refusing.
3. **The CLI chain stays CLI.** The headless CLI signs in with its password, approves its own VS Code authorization
   and keeps the exchanged session. Approval carries the approving session's app, so that session is CLI. Any other
   approval creates a VS Code session, never a web one.
4. **Presence per app.** `user_client_presence(user_id, client, last_seen_at)`, one row per pair, written at most
   once per 60 s per pair; `users.last_seen_at` stays the latest of all; rows are deleted with the account.
5. **Unattended work is not a person.** A CLI sign-in or token refresh never marks anyone online: the server cannot
   tell a CI job, runner or routine from a person, so only the heartbeat the CLI sends during an interactive run
   does. Web, VS Code and unlabelled sessions keep marking presence on sign-in and refresh, as before.
6. **Usage rows** carry a nullable `client_kind` (null = unknown). No backfill, no deletion. chat-service saves the
   app when it accepts a turn or run (Redis, 24 h), because routed work has no token.
7. **Agent usage events.** Each paid call of a run publishes `message.completed` in the zero-retention shape (no
   `content`, no `userContent`, `useMemory: false`), whatever the run's retention setting, with
   `tokenContext: 'CODING_AGENT'`. memory-service stops at a completion without content. Web chat is unchanged and an
   agent run never reaches its publisher, so nothing is counted twice.
8. **Sign-ins** by the extension and CLI publish `user.login` with the app; password logins now send the address
   and user agent; `user.logout` names the app, so the CLI's short bootstrap login and logout read as one.
9. **One admin answer.** A single "usage by app" table (with the coding agent's share) is used by the admin user
   usage dialog, the usage explorer's per-user view, the Observability shell (every page with the shared filters)
   and the user's own usage page. Organization-owner views get no per-member app split.
10. **Whole tokens everywhere.** The usage explorer and observability pages count input and output with the cached,
    cache-write and reasoning slices inside them, as the quota does; the slices stay visible as parts.
11. **Metrics.** auth-service serves `claw_auth_online_users{client}` (gauge, same on every replica: use `max`) and
    `claw_auth_model_requests_total{client}` (counter: use `sum`), internal only, no user label.

## Alternatives rejected

- Deciding the app from the user agent: a guess, and it would have to turn unknown clients into something.
- A new event for agent usage: audit and tracing already read `message.completed`, and its content-less form is an
  accepted contract (zero data retention) that memory-service already honours.
- A per-app filter on every admin page: it answers only after an extra click; one table under the filters answers
  at once with one endpoint.
- Treating a token refresh from any client as presence: an unattended CLI job would keep its owner "online".
- Backfilling old rows from session labels: old CLI logins were stored as web, so a backfill would invent facts.

## Consequences

- Old sessions keep their old label (an old headless run is stored as WEB or VSCODE). Old usage rows read UNKNOWN.
- routing-service also consumes `message.completed`, so agent calls now feed its latency average, latency circuit and
  routing outcome record, as web answers already do.
- Calls made by other services (images, transcription, Threads, workspace actions) name no app and read UNKNOWN.
- A web build or script older than this change signs in as UNKNOWN until it names itself.
- **Rollback:** an auth image from before this change cannot read a session row holding CLI or UNKNOWN (Prisma refuses
  an unknown enum value). Before running it again, set those rows to VSCODE or WEB, or revoke them.
- Not changed by this program: `maxConcurrentRequests` and the monthly provider-cost ceiling are enforced by neither
  client.

## Deploy order

1. auth-service (migrations `20261130090000` and `20261130090100`). It accepts the new optional fields; an older
   chat-service keeps working.
2. chat-service and audit-service, in either order. A new chat-service against an old auth-service also works: auth's
   internal schemas ignore unknown fields.
3. frontend. Its `clientKind: 'WEB'` is accepted by old and new auth.
4. The extension and CLI release. Against an old server the CLI falls back to the label that server accepts.
5. Prometheus is recreated by the deploy script when its config changes (job `claw-auth-clients`).
