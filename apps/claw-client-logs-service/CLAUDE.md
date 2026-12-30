# Claw Client Logs Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

## Service Overview

This is the Client Logs microservice for the Claw platform. It owns frontend/client log ingestion, storage, and querying. Uses MongoDB via Mongoose (NOT Prisma).

## Ownership

- **Client Logs**: Ingest, store, search, and query frontend client logs

## Tech Details

- **Port**: 4010
- **Database**: MongoDB (`claw_client_logs`) via Mongoose
- **Cache**: Redis (shared)
- **Message Broker**: RabbitMQ (shared)

## Collections Owned

- `client_logs`

## Ingestion Has Two Doors, and Only One Is The Right One

- `POST /client-logs` takes ONE event. It stays for compatibility and nothing
  new should use it.
- `POST /client-logs/batch` takes `{ events: [...] }`, up to
  `CLIENT_LOG_BATCH_MAX_EVENTS` (100), and writes them with
  `insertMany(..., { ordered: false })`.

Both are `@Public()` on purpose: a signed-out page failing is exactly the
telemetry worth having.

**Do not add per-event logging to the ingest path.** Telemetry ingestion that
logs about itself at debug AND at info turns a 20-event burst into ~80 server
log lines, which reproduces one layer down the problem the batch endpoint
exists to solve. The repository logs once per batch at debug; the service logs
once per batch. That is the budget.

The client's batch ceiling must stay at or below this service's
`CLIENT_LOG_BATCH_MAX_EVENTS`, or a large flush is rejected whole. See
`docs/04-backend/service-guide-client-logs.md`.

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-client-logs-service`.

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (re-published at +1 h and +24 h). In batches of 1000 it deletes the
`client_logs` documents with the user's `userId`, and first the signed-out documents (`userId` null) that share a
`sessionId` with them (never rows of another user id). Everything else expires by TTL (30 days). A failure throws; a second
run finds nothing and succeeds.
