# Hot Reload Matrix

> What changes need restart vs rebuild vs nothing, and the Prisma migration flow.

---

## 1. Hot Reload Decision Matrix

| Change Type              | Action Required                                  | Downtime | Command                                  |
| ------------------------ | ------------------------------------------------ | -------- | ---------------------------------------- |
| Backend source (`src/`)  | None -- auto-detected by `node --watch`          | 0s       | (automatic)                              |
| Frontend source (`src/`) | None -- auto-detected by Turbopack HMR           | 0s       | (automatic)                              |
| Prisma schema            | Rebuild container (migration runs in entrypoint) | ~30s     | `docker compose up -d --build <service>` |
| `package.json` deps      | Rebuild container                                | ~60s     | `docker compose up -d --build <service>` |
| Dockerfile changes       | Rebuild container                                | ~60s     | `docker compose up -d --build <service>` |
| Docker Compose config    | Recreate containers                              | ~10s     | `docker compose up -d`                   |
| `.env` values            | Restart containers                               | ~5s      | `docker compose restart <service>`       |
| Shared packages          | Rebuild package + restart dependents             | ~30s     | See section 3                            |
| Nginx config             | Restart nginx                                    | ~2s      | `docker compose restart nginx`           |
| New test files           | None -- test runner watches automatically        | 0s       | (automatic in watch mode)                |

---

## 2. How Hot Reload Works

### Backend Services (NestJS)

Every backend service starts through its `docker-entrypoint.dev.sh` (baked into the image, NOT mounted:
changing it needs an image rebuild). Services with Prisma first apply migrations; every entrypoint then
hands over with `exec`, so `npm` is PID 1 and receives the container's signals:

```bash
# docker-entrypoint.dev.sh
npx prisma migrate deploy    # Prisma services only
exec npm run dev             # every service
```

`npm run dev` is the workspace's `dev` script (from the MOUNTED `package.json`, so a restart picks up an
edit): `nodemon --legacy-watch ... --watch src --signal SIGTERM --exec "npm run build && node dist/main.js"`.
nodemon polls the mounted `src/`, rebuilds and restarts the service on a change. The process tree is
`npm run dev` (PID 1) → `sh -c nodemon ...` → nodemon → `sh -c "npm run build && node dist/main.js"` →
`node dist/main.js` (read from `/proc` in claw-health-service and claw-chat-service-1, 2026-11-29).

#### An old node keeps answering after an edit (EADDRINUSE)

On a change nodemon sends SIGTERM to its child, the `sh -c` wrapper. The shell dies at once, nodemon
starts the new build, and the OLD `node dist/main.js`, still running its shutdown hooks with the port
open, is orphaned. The new one dies with `EADDRINUSE`, nodemon prints "app crashed - waiting for file
changes", and the old code keeps answering until it exits (then nothing answers). Reproduced
2026-11-29 in a throwaway container from the claw-health-service image (its own nodemon and `/bin/sh`)
with a server that drains 4 s on SIGTERM: the old v1 answered after the edit, 2 × `EADDRINUSE`, then
no server. With `exec` before `node` the shell IS node, nodemon waits for it to drain, and v2 took
over with no `EADDRINUSE`.

- **Fix (pending, lead-owned `package.json` files):** in every service's `dev` script,
  `--exec "npm run build && exec node dist/main.js"`. The `package.json` is mounted, so a
  `docker restart <container>` applies it; no rebuild.
- **Until then:** before a live check after an edit, `docker restart <container>` (a restart clears
  the whole process namespace), or confirm a single `node dist/main.js` in `/proc` whose PID matches
  the log.

### Frontend (Next.js)

Next.js 16 with Turbopack provides instant HMR (Hot Module Replacement):

- React component changes are reflected without page reload
- CSS changes are injected without reload
- Page route changes may require a soft navigation

The `src/` and `public/` directories are mounted from the host.

### What Gets Mounted (Dev Only)

```yaml
# Backend service volumes
- ./apps/claw-<service>/src:/app/apps/claw-<service>/src
- ./apps/claw-<service>/prisma:/app/apps/claw-<service>/prisma

# Frontend volumes
- ./apps/claw-frontend/src:/app/src
- ./apps/claw-frontend/public:/app/public

# Nginx config
- ./infra/nginx/nginx.conf:/etc/nginx/nginx.conf:ro
```

---

## 3. Shared Package Changes

Shared packages (`packages/shared-*`) are NOT mounted as volumes. They are copied into the container at build time. To propagate changes:

```bash
# 1. Make changes in packages/shared-types (or other shared package)

# 2. Rebuild the affected services
./scripts/claw.sh service:rebuild chat-service routing-service

# OR rebuild all services
./scripts/claw.sh services:rebuild
```

**Build order matters** for shared packages:

```
1. packages/shared-types        (no dependencies)
2. packages/shared-constants    (no dependencies)
3. packages/shared-utilities    (depends on shared-types, shared-constants)
4. packages/shared-rabbitmq     (depends on shared-types, shared-constants)
5. packages/shared-auth         (depends on shared-types, shared-utilities)
6. packages/shared-entitlements (depends on shared-types)
```

---

## 4. Prisma Migration Flow

### Adding a New Migration (Development)

```bash
# 1. Edit the Prisma schema
# apps/claw-chat-service/prisma/schema.prisma

# 2. Generate and apply migration
cd apps/claw-chat-service
npx prisma migrate dev --name add_new_field

# 3. The migration file is created in prisma/migrations/
# 4. Rebuild the container to apply
./scripts/claw.sh service:rebuild chat-service
```

### Automatic Migration on Container Start

The dev entrypoint runs `npx prisma migrate deploy` before starting the application. This applies any pending migrations automatically when:

- The container is rebuilt (`docker compose up -d --build`)
- A new migration file is added to the `prisma/` directory (which is mounted)

### Migration Troubleshooting

```bash
# Check migration status
docker exec claw-chat-service npx prisma migrate status

# Reset database (DESTRUCTIVE)
docker exec claw-chat-service npx prisma migrate reset --force

# Apply migrations manually
docker exec claw-chat-service npx prisma migrate deploy
```

---

## 5. Common Scenarios

### "I changed a service method"

Nothing to do. `node --watch` auto-restarts.

### "I added a new npm dependency"

```bash
./scripts/claw.sh service:rebuild <service-name>
```

### "I changed a Prisma schema"

```bash
# Create migration locally
cd apps/claw-<service> && npx prisma migrate dev --name description

# Rebuild container to apply
./scripts/claw.sh service:rebuild <service-name>
```

### "I changed an environment variable"

```bash
./scripts/claw.sh restart <service-name>
```

### "I changed the nginx config"

```bash
./scripts/claw.sh restart nginx
```

### "I changed a shared package"

```bash
./scripts/claw.sh service:rebuild <all-affected-services>
```

### "I changed a Docker Compose file"

```bash
./scripts/claw.sh up -d
# Docker detects config changes and recreates affected containers
```

### "I added a new service"

```bash
# Full rebuild required
./scripts/claw.sh services:rebuild
```

---

## 6. Important Notes

- **Never use `docker compose build`** alone -- always follow with `up -d` to apply
- **Restart vs Recreate vs Rebuild**: `restart` for code the watcher missed;
  `service:recreate` for a runtime `.env` change (`env_file` is read when a
  container is _created_, so `restart` silently keeps the old value);
  `service:rebuild` for code/dependency changes **and for every
  `NEXT_PUBLIC_*` value**, which is inlined by `next build` and can never be
  picked up by a restart. Full table in
  [`skills/06-docker-toolkit.md`](../../skills/06-docker-toolkit.md).
- **Hot reload does NOT work for**: shared packages, Dockerfiles, compose config, or new dependencies
- **Frontend tests** may have issues with Node.js v24+ due to rollup native binaries -- run inside Docker or use the vitest process cache
