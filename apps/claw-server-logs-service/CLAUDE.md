# Claw Server Logs Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

## Service Overview

This is the Server Logs microservice for the Claw platform. It owns backend/server-side structured log entries. Uses MongoDB via Mongoose (NOT Prisma).

## Ownership

- **Server Logs**: Ingest, store, search, and query server-side structured logs

## Tech Details

- **Port**: 4011
- **Database**: MongoDB (`claw_server_logs`) via Mongoose
- **Cache**: Redis (shared)
- **Message Broker**: RabbitMQ (shared)

## Collections Owned

- `server_logs`

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-server-logs-service`.

## Container log ingestion (ADR-101)

- `POST /server-logs/ingest/containers` takes every container's stdout from
  `claw-log-shipper` (Vector, `infra/vector/vector.yaml`). It needs the
  service token.
- `utilities/container-log.utility.ts` parses pino JSON, Nest's pretty
  format, pino-pretty and plain text at their real level.
- `POST /server-logs` and `/batch` need the service token too. They were
  public and reachable from the internet.
- Never log per-insert lines at info or above: the shipper skips this
  service's info lines, and anything louder loops.

## Ops read channel (ADR-102)

- `modules/ops`: `GET /ops/logs*` behind `OpsTokenGuard`
  (`Authorization: Ops <token>`). It verifies via auth-service, caches for
  30 s and fails closed.
- Read-only: never add a POST under `/ops`.

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (re-published at +1 h and +24 h). Server log lines are operational
records and stay; in batches of 1000 the `userId` field is removed (`$unset`) from every line that carries the user's id.
Not covered: an id or e-mail inside the free `message`, `errorMessage` or `metadata` text, and the raw container lines
(they expire by the 30-day TTL). A failure throws; a second run finds nothing and succeeds.
