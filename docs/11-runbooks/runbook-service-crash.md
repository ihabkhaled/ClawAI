# Runbook: Service Crash Recovery

## Symptoms

- Service returns 502/503 from Nginx
- Health endpoint reports service as unhealthy
- Docker container in "Restarting" or "Exited" state
- Frontend shows "Service unavailable" errors
- Container log repeats `[entrypoint] exec node dist/main.js` followed by
  `ReferenceError: __dirname is not defined in ES module scope` — the build is
  fine and migrations applied; the entrypoint itself references a CommonJS
  global. Every service is `"type": "module"`, so `dist/*.js` is ESM. Fix the
  source (`import.meta.dirname`), never the container. See
  [build-system.md § Gotchas](../08-runtime-devops/build-system.md#7-gotchas--troubleshooting).

## Diagnosis Steps

### 1. Check Container Status

chat-service has no fixed container name: `claw-chat-service-1` below is its first replica
(`docker ps --filter name=claw-chat-service` lists them all).

```bash
# See all containers and their states
./scripts/claw.sh status

# Check specific service
docker ps -a --filter name=claw-chat-service
```

Look for:

- **Exited (1)**: Application error (bad code, unhandled exception)
- **Exited (137)**: OOM killed (out of memory)
- **Restarting**: Crash loop (failing on startup repeatedly)

### 2. Read Container Logs

```bash
# Last 100 lines of a specific service
docker logs --tail=100 claw-chat-service-1

# Follow logs in real time
./scripts/claw.sh logs chat-service

# Logs since a specific time
docker logs --since 5m claw-chat-service-1
```

Look for:

- `Error: listen EADDRINUSE` -- port conflict
- `Error: connect ECONNREFUSED` -- dependency not ready
- `[migrate] FAILED: ...` or a driver connection error -- database connection failed or the database was refused
- `SIGTERM` / `SIGKILL` -- container was killed
- `JavaScript heap out of memory` -- OOM in Node.js

### 3. Check Dependencies

```bash
# Is the database running?
docker ps -a --filter name=claw-pg-chat

# Is RabbitMQ running?
docker ps -a --filter name=claw-rabbitmq

# Is Redis running?
docker ps -a --filter name=claw-redis
```

### 4. Check Resource Usage

```bash
# Container resource usage
docker stats --no-stream

# Check disk space
docker system df
```

## Recovery Procedures

### Simple Restart (Most Common)

For code-related crashes or transient failures:

```bash
docker restart claw-chat-service-1
```

Wait 10-15 seconds, then verify:

```bash
docker ps -a --filter name=claw-chat-service
# Should show "Up" and "(healthy)"
```

### Restart with Fresh Logs

```bash
docker restart claw-chat-service-1
./scripts/claw.sh logs chat-service
```

Watch for successful startup messages:

- `Nest application successfully started`
- `Connected to database`
- `RabbitMQ connection established`

### Full Rebuild (Dependency Changes)

If `package.json` or `Dockerfile` changed:

```bash
./scripts/claw.sh service:rebuild chat-service
```

### Database Migration Issue

If the crash is caused by a schema mismatch. A `[migrate] FAILED: ...` line names the cause; see the
[Prisma 8 runbook](runbook-prisma-8-migration.md#when-a-service-refuses). The commands below are for the development
stack. In a production image, run them from `/app` as `node tools/prisma/orm-cli.mjs ...` and
`node tools/prisma/migrate-service.mjs`.

```bash
# Check migration status
docker exec claw-chat-service-1 node ../../tools/prisma/orm-cli.mjs migration status

# Run pending migrations
docker exec claw-chat-service-1 npm run migrate
```

### OOM Kill Recovery

If `docker stats` shows high memory usage:

1. Check for memory leaks in the service code (common: unclosed streams, growing arrays)
2. Increase the container memory limit in `docker/docker-compose.dev.services.yml` (prod: `docker/docker-compose.prod.services.yml`):
   ```yaml
   deploy:
     resources:
       limits:
         memory: 1G
   ```
3. Recreate the service so it picks up the new limit: `./scripts/claw.sh service:recreate chat-service`

### Nuclear Option (Full Stack Restart)

If multiple services are affected:

```bash
./scripts/claw.sh down
./scripts/claw.sh up -d
```

This restarts everything. Databases retain data (volumes persist). Services take 30-60 seconds to become healthy.

## Prevention

- **Health checks**: Every service has a Docker healthcheck. Monitor via `docker compose ps`.
- **Structured logging**: All services log to stdout in JSON format. Use `docker compose logs` to investigate.
- **Graceful shutdown**: Services handle SIGTERM to close connections cleanly.
- **Dependency ordering**: `depends_on` with health checks ensures services start in the right order.
- **Auto-restart**: Docker Compose `restart: unless-stopped` automatically restarts crashed containers.

## Escalation

If the service crashes repeatedly after restart:

1. Check for recent code changes: `git log --oneline -5`
2. Revert the last commit: `git revert HEAD`
3. Rebuild and restart the affected service
4. Investigate the reverted commit for the root cause
