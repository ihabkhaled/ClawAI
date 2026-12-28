# Service Guide: claw-server-logs-service

## Overview

| Property    | Value                             |
| ----------- | --------------------------------- |
| Port        | 4011                              |
| Database    | MongoDB (`claw_server_logs`)      |
| ODM         | Mongoose 8.x via @nestjs/mongoose |
| Env prefix  | `SERVER_LOGS_`                    |
| Nginx route | `/api/v1/server-logs`             |

The server logs service collects structured logs from all backend microservices via RabbitMQ events. It stores them in MongoDB with a 30-day TTL and provides a query API for the observability dashboard.

## Data Model (MongoDB)

### ServerLog

| Field       | Type    | Notes                                      |
| ----------- | ------- | ------------------------------------------ |
| level       | String  | LogLevel (DEBUG, INFO, WARN, ERROR, FATAL) |
| message     | String  | Log message                                |
| serviceName | String  | Source service name                        |
| module      | String? | NestJS module name                         |
| action      | String? | Action being performed                     |
| requestId   | String? | X-Request-ID for correlation               |
| traceId     | String? | Distributed tracing ID                     |
| userId      | String? | User who triggered the action              |
| threadId    | String? | Chat thread context                        |
| metadata    | Object? | Additional structured data                 |
| error       | Object? | Error details (message, stack)             |
| timestamp   | Date    | When the log was generated                 |
| createdAt   | Date    | When stored (TTL index anchor)             |

### TTL Configuration

```javascript
{ createdAt: 1 }, { expireAfterSeconds: 2592000 } // 30 days
```

## Ingestion via RabbitMQ

Unlike the client logs service (HTTP), server logs arrive via the RabbitMQ event bus:

1. Each backend service publishes `log.server` events using the `StructuredLogger` from `@claw/shared-rabbitmq`
2. The server-logs service subscribes to the `log.server` pattern
3. Events are validated and stored in MongoDB
4. DLQ (dead-letter queue) handles failed processing with 3 retries

### StructuredLogger

The shared `StructuredLogger` class provides a consistent logging interface:

```typescript
// In any backend service:
structuredLogger.info('User created', {
  action: 'CREATE_USER',
  userId: 'abc123',
  module: 'AuthService',
});
// This publishes a log.server event to RabbitMQ
```

## API Endpoints

| Method | Path      | Auth           | Description                        |
| ------ | --------- | -------------- | ---------------------------------- |
| GET    | /         | ADMIN/OPERATOR | Query logs (paginated, filterable) |
| GET    | /stats    | ADMIN          | Aggregated log statistics          |
| GET    | /services | ADMIN          | List distinct service names        |

## Query Filters

| Parameter   | Type     | Description                  |
| ----------- | -------- | ---------------------------- |
| level       | String   | Filter by log level          |
| serviceName | String   | Filter by source service     |
| module      | String   | Filter by module name        |
| action      | String   | Filter by action type        |
| requestId   | String   | Correlate logs by request ID |
| userId      | String   | Filter by user               |
| threadId    | String   | Filter by chat thread        |
| startDate   | DateTime | Logs after this date         |
| endDate     | DateTime | Logs before this date        |
| search      | String   | Full-text search in message  |
| page        | Number   | Pagination page              |
| pageSize    | Number   | Items per page (max 100)     |

## Elasticsearch-Ready Design

The schema is designed to be compatible with Elasticsearch/OpenSearch for future migration:

- Fields are typed consistently (no mixed types)
- `requestId` and `traceId` enable distributed tracing
- `serviceName` acts as a natural index/partition key
- Timestamps use ISO 8601 format
- Metadata is structured (not free-form strings)

When migrating to Elasticsearch, the MongoDB consumer would be replaced with a Logstash/Filebeat pipeline, or a dual-write consumer could be added.

## Request ID Correlation

The `X-Request-ID` header flows through the entire request lifecycle:

1. Frontend generates a UUID and sets `X-Request-ID` header
2. Nginx passes it through to the backend service
3. Each service includes it in all log events
4. Inter-service HTTP calls forward the header
5. The observability dashboard can filter all logs for a single request across services

## MongoDB Indexes

| Index                | Purpose                  |
| -------------------- | ------------------------ |
| `{ createdAt: 1 }`   | TTL expiration (30 days) |
| `{ serviceName: 1 }` | Service-level filtering  |
| `{ level: 1 }`       | Level-based queries      |
| `{ requestId: 1 }`   | Request correlation      |
| `{ userId: 1 }`      | User activity tracking   |
| `{ timestamp: -1 }`  | Recent logs (descending) |

## Container log ingestion (ADR-101, 2026-09-19)

| Method | Route                                   | Auth          | Purpose                                                                   |
| ------ | --------------------------------------- | ------------- | ------------------------------------------------------------------------- |
| POST   | `/api/v1/server-logs/ingest/containers` | Service token | Every container's stdout/stderr from `claw-log-shipper` (Vector), batched |
| POST   | `/api/v1/server-logs`                   | Service token | Was `@Public()`; reachable from the internet until this change            |
| POST   | `/api/v1/server-logs/batch`             | Service token | Same                                                                      |

Shipped rows carry `action=container_log`. Runbook: [skills/read-production-logs.md](../../skills/read-production-logs.md).

## Ops read channel (ADR-102)

| Method | Route                         | Auth                    |
| ------ | ----------------------------- | ----------------------- |
| GET    | `/api/v1/ops/logs`            | `Ops <token>` LOGS_READ |
| GET    | `/api/v1/ops/logs/stats`      | same                    |
| GET    | `/api/v1/ops/logs/timeseries` | same                    |

## Account deletion (2026-12-12)

Operational lines are kept (what happened, where, when); the link to the person is cut. On `user.deleted` (and the +1 h /
+24 h re-deliveries) the module removes the `userId` field from the lines that carry it, 1000 per batch (find ids, then
`updateMany` with `$unset`). Every change removes the line from its own filter, so a second run is a no-op; a failure
throws and the broker retries, then dead-letters. Not covered: personal text inside `message`, `errorMessage`, `metadata`
or container stdout; the 30-day TTL removes those lines.

## Internal log window (2026-12-29)

`GET /api/v1/internal/server-logs/window`, for the watchdog's incident evidence. `Authorization: Service <token>`
(`ServiceTokenGuard`); nginx answers 404 for every `/api/v1/internal/*` path, so it is reachable only inside the stack.

| Query        | Rule                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| `from`, `to` | ISO 8601, `to` after `from`, at most 10 minutes apart                                                         |
| `services`   | required, comma separated, from `LOG_WINDOW_SERVICES` (app services, nginx, `pg-*`, redis, mongodb, rabbitmq) |
| `requestId`  | optional, exact match                                                                                         |

Answer: `{ rows: [{ time, service, level, message }], truncated }`, oldest first. At most 200 rows, 1000 characters per
message and 128 KiB of rows; the database read stops after 5 s. Unknown parameters are refused (400).

- **Time** is `occurredAt` (the container's own stamp, stored at ingest). Rows without it (published over RabbitMQ or
  HTTP, or ingested before this change) use `createdAt`.
- **Request id** of nginx access lines is read from `rid=` at ingest; older nginx rows have none.
- **Redaction** happens on the way out: credential headers and schemes, JWTs, key shapes, URL passwords, secret-named
  values, one-time codes in query strings, e-mails, `+` phone numbers, card-like numbers, and for `pg-*` or SQL lines
  every quoted literal and Postgres row values. **Not** removed: IP addresses (they are the evidence), user ids,
  and names or other free personal text. Log lines are attacker-written: a caller shows them as plain text only.
- No lines is not proof that nothing happened (the shipper drops debug and health lines, and may drop under load).
