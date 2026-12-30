# Environment Ownership Map

**335 environment variables** (`.ai/manifests/environment-variables.json`). A
single root `.env` (copy from `.env.example`) drives everything; all services use
`env_file: .env`. Config is read through a **Zod-validated AppConfig** — never
`process.env` directly (`rules/02-backend-rules.md`).

## Variable groups

| Group                     | Examples                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General                   | `NODE_ENV`, `CORS_ORIGINS`, `THROTTLE_TTL/LIMIT`, `CLAW_LOCAL_AI`, `CLAW_HOSTNAME`                                                                                                                                                                                                                                                                                                                                     |
| PostgreSQL (×19)          | `PG_<SVC>_USER/PASSWORD/DB/PORT`, `<SVC>_DATABASE_URL`                                                                                                                                                                                                                                                                                                                                                                 |
| MongoDB                   | `MONGO_USER/PASSWORD/DB/PORT`, `AUDIT_MONGODB_URI`, `CLIENT_LOGS_MONGODB_URI`, `SERVER_LOGS_MONGODB_URI`                                                                                                                                                                                                                                                                                                               |
| Security Watchdog Mongo   | `WATCHDOG_MONGO_PASSWORD`, `WATCHDOG_MONGO_URI` (own container, installer-generated, manifest-checked), `WATCHDOG_AUTO_ACTION_ENABLED` (pinned `false`), `WATCHDOG_LOGIN_PATHS` (sign-in paths the watchdog checks, default `/api/v1/auth/login`), `WATCHDOG_DB_MONITOR_PASSWORD`, `WATCHDOG_POSTGRES_URL`, `WATCHDOG_REDIS_URL`, `WATCHDOG_MONGO_TARGETS_URL` (written by `infra/watchdog-db-provision/provision.sh`) |
| Live Intelligence         | `LIVE_SERVICE_URL/PORT`, `LIVE_DATABASE_URL`, `PG_LIVE_*`, `LIVE_ALLOW_HTTP_SOURCES`, `LIVE_WORKER_MAX_CONCURRENCY`, `LIVE_TWITCH_CLIENT_ID` (live-service; no secret, policy is a DB row), `LIVE_ROLE` (below)                                                                                                                                                                                                        |
| Incident service          | `CLAW_INCIDENT_SERVICE` (default `false`; the production compose profile, read by `claw.sh`, `deploy-prod.sh` and health-service), `INCIDENT_SERVICE_URL/PORT`, `INCIDENT_DATABASE_URL`, `PG_INCIDENT_*`. One secret of its own, the optional `INCIDENT_HEAL_TOKEN` (32+ characters; unset or empty refuses the fix runner); limits are registry settings, kill switches are database rows                             |
| Redis / RabbitMQ          | `REDIS_URL/PORT`, `RABBITMQ_USER/PASSWORD/URL/PORT/MANAGEMENT_PORT`                                                                                                                                                                                                                                                                                                                                                    |
| JWT / crypto              | `JWT_SECRET`, `JWT_ACCESS_EXPIRY`, `JWT_REFRESH_EXPIRY`, `ENCRYPTION_KEY`, `INTER_SERVICE_AUTH_TOKEN`                                                                                                                                                                                                                                                                                                                  |
| Grafana (ADR-115)         | `GRAFANA_SECRET_KEY` (Grafana's own encryption key; blank = Grafana default; no Grafana password exists)                                                                                                                                                                                                                                                                                                               |
| Admin seed                | `ADMIN_EMAIL/USERNAME/PASSWORD`                                                                                                                                                                                                                                                                                                                                                                                        |
| Frontend                  | `NEXT_PUBLIC_API_URL/APP_NAME/APP_URL`, `FRONTEND_PORT`                                                                                                                                                                                                                                                                                                                                                                |
| Outbound email            | `CONTACT_EMAIL_ENABLED/PROVIDER/FROM`, `CONTACT_SMTP_HOST/PORT/SECURE/USER/PASS` (health-service also reads them and `CONTACT_EMAIL_TO` for the scanner alert, ADR-268; workspace-service reads them for file delivery, ADR-321)                                                                                                                                                                                       |
| Deployment control        | `DEPLOYMENT_STATUS_FILE`, `DEPLOYMENT_AUTOMATION_FILE`, `GITHUB_DEPLOY_TOKEN/REPOSITORY/REF` (auth-service only)                                                                                                                                                                                                                                                                                                       |
| Payment / billing         | `PAYPAL_*`, `PAYMOB_*`, `PAYMENT_TOKEN_ENCRYPTION_*`, `FX_*`, `PAYMENT_*_INTERVAL_MS`, `PAYMENT_GATEWAY_*`                                                                                                                                                                                                                                                                                                             |
| Distributed origins       | `CLAW_<SVC>_ORIGIN`, including `CLAW_PAYMENT_ORIGIN`; internal service routes remain private                                                                                                                                                                                                                                                                                                                           |
| Per-service ports         | `AUTH_PORT`, `CHAT_PORT`, …, `CLIENT_LOGS_PORT`, `SERVER_LOGS_PORT`                                                                                                                                                                                                                                                                                                                                                    |
| Inter-service URLs        | `<SVC>_SERVICE_URL`                                                                                                                                                                                                                                                                                                                                                                                                    |
| TLS                       | `HTTPS_CERT_PATH`, `HTTPS_KEY_PATH`, `NODE_EXTRA_CA_CERTS`                                                                                                                                                                                                                                                                                                                                                             |
| Ollama / local AI         | `OLLAMA_BASE_URL`, `OLLAMA_API_KEY`, `OLLAMA_ROUTER_MODEL`, `AUTO_PULL_MODELS`, `COMFYUI_BASE_URL`, `STABLE_DIFFUSION_URL`                                                                                                                                                                                                                                                                                             |
| llama.cpp                 | `LLAMACPP_DATA_PATH`, `LLAMACPP_BINARY_VERSION`, `LLAMACPP_GPU_BACKEND`, `HUGGINGFACE_TOKEN`, …                                                                                                                                                                                                                                                                                                                        |
| Files / OCR / ZIP         | `FILE_STORAGE_PATH`, `CLAMAV_HOST/PORT/ENABLED`, `OCR_*`, `ZIP_*`, `FILE_RETENTION_*`                                                                                                                                                                                                                                                                                                                                  |
| Memory/Context V2         | `MEMORY_V2_ENABLED`, `CONTEXT_V2_ENABLED`, `RETRIEVAL_V2_ENABLED`, `MEMORY_EXTRACTION_MODEL`, `RETRIEVAL_*`                                                                                                                                                                                                                                                                                                            |
| Workspace                 | `GITHUB_*`, `GITLAB_*`, `JIRA_*`, `SLACK_*`, `GOOGLE_*`, `*_WEBHOOK_SECRET`, `WORKSPACE_SYNC_*`, `AUTO_SUGGEST_*`                                                                                                                                                                                                                                                                                                      |
| Routing feature flags     | `ROUTING_*_ENABLED`, `ROUTING_V2_CANARY_PERCENT`, `ROUTER_COMPACT_PROMPT`                                                                                                                                                                                                                                                                                                                                              |
| Compare/Judge/file attach | `ENABLE_ANTHROPIC_NATIVE_PDF`, `ENABLE_GEMINI_FILES_API`, `GEMINI_FILES_API_*`                                                                                                                                                                                                                                                                                                                                         |
| Runtime V2 native tools   | `CHAT_NATIVE_TOOL_CALLING_ENABLED`, `CHAT_TOOL_CATALOG_MAX_BYTES`                                                                                                                                                                                                                                                                                                                                                      |

Ports for **client-logs (`CLIENT_LOGS_PORT`) and server-logs
(`SERVER_LOGS_PORT`) are env-only** — no shared-constants constant. See
[port-and-service-map.md](port-and-service-map.md).

## Per-container variables (live-service, 2026-11-29)

One image runs as two production containers (Highlight Studio), so one variable
is owned by the compose files, not by `.env`, and every platform secret is withheld
from one container.

| Variable                 | Owner and where it is set                                                                                                                                                                              | Rule                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `LIVE_ROLE`              | **New.** `docker/docker-compose.{dev,prod}.services.yml` per container (dev `all`; prod `live-service` `api`, `highlight-worker` `highlight-worker`). Not in `.env`.                                   | `api` \| `highlight-worker` \| `all`; **unset means `api`**; an unknown value refuses to boot. Only `api`, `all` or unset migrate and seed. |
| `RESEARCH_ROLE`          | **New (2026-12-17).** `docker/docker-compose.{dev,prod}.services.yml` per container (dev `all`; prod `research-service` `api`, `research-worker` `worker`). Not in `.env`.                             | `api` \| `worker` \| `all`; unset is `all` outside production; production refuses unset and `all` (`AppConfig`).                            |
| `CONVERT_WORKER_URL`     | **New (2026-12-22), not a secret.** `docker/docker-compose.{dev,prod}.services.yml` on `file-service` only. The `convert-worker` container gets `CONVERT_WORKER_PORT` and nothing else. Not in `.env`. |
| `ENCRYPTION_KEY`         | Shared key (auth and connector already read it); **now also read by live-service**. Production `.env`; the manifest requires `hex64` for `live-service`.                                               | 64 hex characters, not all zeros, blank = unset. **Never given to `highlight-worker`, which refuses to boot with it.**                      |
| `JWT_SECRET`             | Shared. Production `.env`.                                                                                                                                                                             | Required (32+ characters) for `api` and `all`. **Never given to `highlight-worker`, which refuses to boot with it.**                        |
| `HIGHLIGHT_WORKER_TOKEN` | **New secret (ADR-237).** Production `.env`; manifest `hex64` for `live-service` and `highlight-worker`; installers generate it.                                                                       | Must differ from the inter-service token, `JWT_SECRET` and `ENCRYPTION_KEY`. Optional for `api` (gateway then refuses everything).          |
| `HIGHLIGHT_EGRESS_URL`   | **New, not a secret.** Set by `docker/docker-compose.prod.services.yml` on `highlight-worker` only. Not in `.env`.                                                                                     | Required for `highlight-worker` (its only route to the internet); no other role reads it.                                                   |

The worker decodes untrusted media, so compose gives it no `env_file`: an explicit
list whose only secret is `HIGHLIGHT_WORKER_TOKEN`
([highlight worker runbook](../docs/11-runbooks/runbook-highlight-worker.md)).

## Mandatory propagation checklist (adding/renaming a var)

An env var is not "added" until it exists in **every** place. From `CLAUDE.md`
MANDATORY Change Checklist:

1. `.env.example` — with an example value
2. `.env` — a working dev value
3. `scripts/install.sh` — generated .env block
4. `scripts/install.ps1` — Windows installer
5. **ALL split docker compose files** — `docker/docker-compose.{dev,prod}.{databases,services,ollama}.yml` (+ GPU overlays if GPU-related)
6. Service's Zod AppConfig schema (so it validates)
7. `docs/06-data/environment-variables.md`
8. `CLAUDE.md` env section if it introduces a new group/pattern

For a **new service** additionally: `packages/shared-constants` (port + name),
`apps/claw-health-service` (health list), `.github/workflows/ci.yml` (test env),
`infra/nginx/locations.conf` and `infra/nginx/nginx.distributed.conf.template`,
`scripts/install-tls.{sh,ps1}` (SAN hostname), and for any password, URL or key the
service needs, `scripts/prod-required-env.manifest` (the production `.env`: a missing
value fails the deploy preflight). The full ordered list:
[skills/add-a-new-service.md](../skills/add-a-new-service.md).

## Rules

- **Never `process.env` directly** — go through the Zod-validated AppConfig.
- **Never log** `JWT_SECRET`, `ENCRYPTION_KEY`, `*_PASSWORD`, `*_SECRET`,
  `*_TOKEN`, `OLLAMA_API_KEY`, OAuth client secrets — Pino redaction is
  configured; extend it, don't bypass.
- **Never expose secrets to the frontend** — only `NEXT_PUBLIC_*` reach the
  browser.
- Adding a var that a compose file misses causes "container not found" / missing
  config at boot. The infra pack ([task-router.md](task-router.md)) covers this.

Regenerate the list any time: `.ai/manifests/environment-variables.json` is
produced by `npm run knowledge:build`.

Review when: an env var is added, removed or changes owner, or the installers or compose files change.
