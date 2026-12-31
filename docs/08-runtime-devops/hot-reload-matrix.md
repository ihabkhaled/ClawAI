# Hot Reload Matrix

> What changes need restart vs rebuild vs nothing, and the Prisma migration flow.

---

## 1. Hot Reload Decision Matrix

| Change Type              | Action Required                                | Downtime | Command                                  |
| ------------------------ | ---------------------------------------------- | -------- | ---------------------------------------- |
| Backend source (`src/`)  | None -- auto-detected by nodemon               | 0s       | (automatic)                              |
| Frontend source (`src/`) | None -- auto-detected by Turbopack HMR         | 0s       | (automatic)                              |
| Prisma contract          | Restart container (entrypoint emits, migrates) | ~30s     | `docker compose restart <service>`       |
| `package.json` deps      | Rebuild container                              | ~60s     | `docker compose up -d --build <service>` |
| Dockerfile changes       | Rebuild container                              | ~60s     | `docker compose up -d --build <service>` |
| Docker Compose config    | Recreate containers                            | ~10s     | `docker compose up -d`                   |
| `.env` values            | Restart containers                             | ~5s      | `docker compose restart <service>`       |
| Shared packages          | Rebuild package + restart dependents           | ~30s     | See section 3                            |
| Nginx config             | Restart nginx                                  | ~2s      | `docker compose restart nginx`           |
| New test files           | None -- test runner watches automatically      | 0s       | (automatic in watch mode)                |

---

## 2. How Hot Reload Works

### Backend Services (NestJS)

Every backend service starts through its `docker-entrypoint.dev.sh` (baked into the image, NOT mounted:
changing it needs an image rebuild). Services with Prisma first apply migrations; every entrypoint then
hands over with `exec`, so `npm` is PID 1 and receives the container's signals:

```bash
# docker-entrypoint.dev.sh
npm run prisma:generate      # Prisma services only
npm run migrate              # Prisma services only
exec npm run dev             # every service
```

`npm run dev` is the workspace's `dev` script (from the MOUNTED `package.json`, so a restart picks up an
edit): `nodemon --legacy-watch ... --watch src --signal SIGTERM ../../tools/dev/serve-dev.mjs`. nodemon
polls the mounted `src/` and, on a change, restarts one plain node file. It **forks** that file, with no
`sh -c` in between, and the file ([`tools/dev/serve-dev.mjs`](../../tools/dev/serve-dev.mjs), from the
mounted `tools/`) runs `npm run build` and then loads `dist/main.js` **in the same process**. The tree is
`npm run dev` (PID 1) → `sh -c nodemon ...` → nodemon → `node ../../tools/dev/serve-dev.mjs`, and that
last process is the server. Production images start `node dist/main.js` and never see the runner.

- **Restart.** SIGTERM reaches the server itself, and nodemon starts the next one only after it has
  exited. An app with no signal handler stops at once. One that drains (chat-service has shutdown
  hooks) gets 8 s and is then ended, so an open stream cannot stop the reload.
- **A change during the build** stops the whole build (its process group) before the next one starts.
- **A failed build** leaves nothing serving: nodemon prints "app crashed - waiting for file changes".
- **In the process list** the server shows as `serve-dev.mjs`, not `dist/main.js`.

`tools/__tests__/dev-server-single-process.test.mjs` fails on any dev script that goes back to
`--exec`, a shell chain or starting `dist/main.js` itself.

#### Why: an old node kept answering after an edit (EADDRINUSE), fixed 2026-11-30

The old script was `--exec "npm run build && node dist/main.js"`, so nodemon's child was a shell and
the server its grandchild. The dev images have no `ps`, so nodemon 3.1.14 finds descendants through
`pstree.remy`'s `/proc` fallback: it lists `/proc` in **text** order and walks the list once, keeping
a process only when its parent has already been seen. A child whose PID sorts before its parent's as
text (`10049` under `9990`) is invisible; run against the library in a dev container,
`pidsForTree` returned the shell alone. nodemon then signalled only the shell. The node was never
told to stop: it was adopted by PID 1 and kept the port, the new one died with `EADDRINUSE`, and the
old code kept answering. On 2026-11-30 the claw-file-generation-service container held such a node,
19 hours old, with `EADDRINUSE :::4013` in its log. A server slow to drain gave the same symptom a
second way (reproduced 2026-11-29). Adding `exec` would have fixed only part of it and broken
`npm run dev` on a Windows host, where the shell is `cmd`.

A container started before this change keeps the old script until it is restarted:
`docker restart <container>` (the `package.json` is mounted; no rebuild).

Dev containers' PID 1 (`npm`) does not reap adopted children, so a long-running container can list
zombie processes. They hold no memory or port; a container restart clears them.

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
# 1. Edit the contract
# apps/claw-chat-service/prisma/contract.prisma

# 2. Plan the migration (needs no database)
cd apps/claw-chat-service
npm run migrate:dev -- --name add_new_field

# 3. The migration is written to prisma/migrations/app/<timestamp>_add_new_field/
# 4. Restart the container to apply it
docker compose restart chat-service
```

### Automatic Migration on Container Start

The dev entrypoint runs `npm run prisma:generate` and `npm run migrate` before starting the application. This applies
any pending migrations when the container starts or restarts (`prisma/` and `tools/` are mounted).

### Migration Troubleshooting

```bash
# Check migration status (from the service folder in the container)
docker exec claw-chat-service-1 node ../../tools/prisma/orm-cli.mjs migration status

# Check the database against the contract
docker exec claw-chat-service-1 node ../../tools/prisma/orm-cli.mjs db verify

# Apply migrations manually
docker exec claw-chat-service-1 npm run migrate
```

There is no reset command. To reset a development database, remove its volume and start the stack again.

---

## 5. Common Scenarios

### "I changed a service method"

Nothing to do. nodemon rebuilds and restarts the service.

### "I added a new npm dependency"

```bash
./scripts/claw.sh service:rebuild <service-name>
```

### "I changed a Prisma contract"

```bash
# Plan the migration locally
cd apps/claw-<service> && npm run migrate:dev -- --name description

# Restart the container to apply
docker compose restart <service-name>
```

### "I changed an environment variable"

```bash
docker restart claw-<service-name>
```

### "I changed the nginx config"

```bash
docker restart claw-nginx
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
