/**
 * Canonical compose-service names this watcher expects to find running in
 * the prod stack. Sourced from `docker/docker-compose.prod.services.yml` and
 * `docker/docker-compose.prod.databases.yml` — see
 * docs/08-runtime-devops/docker-guide.md ("23 backend services").
 *
 * A container whose compose-service (label or derived name) is not in this
 * list is unexpected — a 'confirmed-threat' finding. Add the new service
 * here (or to `WATCHDOG_EXTRA_KNOWN_CONTAINERS`) in the same change that adds
 * it to a compose file; see skills/add-a-new-service.md.
 */
export const DEFAULT_KNOWN_COMPOSE_SERVICES: readonly string[] = [
  // 23 backend services (docs/08-runtime-devops/docker-guide.md count:services)
  'auth-service',
  'chat-service',
  'connector-service',
  'routing-service',
  'memory-service',
  'file-service',
  'audit-service',
  'ollama-service',
  'client-logs-service',
  'server-logs-service',
  'health-service',
  'image-service',
  'workspace-service',
  'agent-service',
  'research-service',
  // Deep research job worker: research-service's image with RESEARCH_ROLE=worker, no published port
  'research-worker',
  'payment-service',
  'llamacpp-service',
  'file-generation-service',
  'threads-service',
  'thread-generation-service',
  'plugin-service',
  'live-service',
  'incident-service',

  // Edge / app
  'nginx',
  'frontend',

  // Highlight pipeline (ADR-259, ADR-268)
  'highlight-db-relay',
  'highlight-egress',
  'highlight-clamav',
  'highlight-worker',
  // yt-dlp, run away from live-service's secrets
  'video-downloader',
  // Opens users' files for file-service: no secret, no port, one internal network
  'convert-worker',

  // Security watchdog and its own database (ADR-274)
  'security-watchdog',
  'mongo-security-watchdog',

  // Observability
  'prometheus',
  'grafana',
  'log-shipper',

  // Research scraper sidecars (ADR-121)
  'crawl4ai',
  'flaresolverr',
  'firecrawl-api',
  'firecrawl-playwright',
  'firecrawl-redis',
  'firecrawl-rabbitmq',
  'firecrawl-postgres',
  'scraper-egress',
  // Headless Chromium of research-service's rendering tier (ADR-292): internal network only, exit via scraper-egress
  'research-browser',

  // Databases (docker-compose.prod.databases.yml)
  'pg-auth',
  'pg-chat',
  'pg-connector',
  'pg-routing',
  'pg-memory',
  'pg-files',
  'pg-ollama',
  'pg-images',
  'pg-workspace',
  'pg-research',
  'pg-thread-generation',
  'pg-threads',
  'pg-plugin',
  'pg-live',
  'pg-incident',
  'pg-payments',
  'pg-agent',
  'pg-llamacpp',
  'pg-file-generations',
  'mongodb',
  'redis',
  'rabbitmq',
  'clamav',
];

/**
 * The 23 NestJS backend services this monorepo builds itself (as opposed to
 * vendored third-party images — postgres, redis, rabbitmq, mongo, nginx,
 * clamav, grafana, prometheus, the firecrawl/crawl4ai sidecars). Root-process
 * detection only applies to this subset: our own Dockerfiles are the ones
 * documented to default to a non-root user, and policing a vendor image's
 * own root conventions is out of scope and would just be noise.
 */
export const DEFAULT_BACKEND_COMPOSE_SERVICES: readonly string[] = [
  'auth-service',
  'chat-service',
  'connector-service',
  'routing-service',
  'memory-service',
  'file-service',
  'audit-service',
  'ollama-service',
  'client-logs-service',
  'server-logs-service',
  'health-service',
  'image-service',
  'workspace-service',
  'agent-service',
  'research-service',
  'research-worker',
  'payment-service',
  'llamacpp-service',
  'file-generation-service',
  'threads-service',
  'thread-generation-service',
  'plugin-service',
  'live-service',
  'incident-service',
  'convert-worker',
];

/**
 * Services the docker guide documents as intentionally starting
 * `user: '0:0'` (their entrypoints repair the bind-mounted volume's
 * ownership, then drop to `nestjs` via `runuser`) — see
 * docs/08-runtime-devops/docker-guide.md, "Every image defaults to a
 * non-root user. Production compose starts only `file-service` and
 * `llamacpp-service` with `user: '0:0'`...". Any other backend service
 * reporting root is anomalous.
 */
export const DEFAULT_ROOT_ALLOWED_COMPOSE_SERVICES: readonly string[] = [
  'file-service',
  'llamacpp-service',
];
