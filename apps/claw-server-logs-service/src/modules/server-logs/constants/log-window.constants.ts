/**
 * Bounds of the internal log-window read (watchdog incident evidence). The route is
 * service-token only and nginx answers 404 for every `/api/v1/internal/*` path.
 */

// invariant(security): the longest slice of time one internal read may return
export const LOG_WINDOW_MAX_MS = 10 * 60 * 1000;
// invariant(security): most rows one read returns
export const LOG_WINDOW_MAX_ROWS = 200;
// invariant(security): total UTF-8 bytes of the returned rows
export const LOG_WINDOW_MAX_BYTES = 128 * 1024;
// invariant(security): the database gives up on a read that takes longer
export const LOG_WINDOW_QUERY_TIMEOUT_MS = 5_000;

/** Services whose lines may be read. Anything else is refused. */
export const LOG_WINDOW_SERVICES = [
  'nginx',
  'agent-service',
  'audit-service',
  'auth-service',
  'chat-service',
  'client-logs-service',
  'connector-service',
  'file-generation-service',
  'file-service',
  'frontend',
  'health-service',
  'image-service',
  'incident-service',
  'live-service',
  'llamacpp-service',
  'memory-service',
  'ollama-service',
  'payment-service',
  'plugin-service',
  'research-service',
  'routing-service',
  'security-watchdog',
  'server-logs-service',
  'thread-generation-service',
  'threads-service',
  'workspace-service',
  'pg-agent',
  'pg-auth',
  'pg-chat',
  'pg-connector',
  'pg-file-generations',
  'pg-files',
  'pg-images',
  'pg-incident',
  'pg-live',
  'pg-llamacpp',
  'pg-memory',
  'pg-ollama',
  'pg-payments',
  'pg-plugin',
  'pg-research',
  'pg-routing',
  'pg-thread-generation',
  'pg-threads',
  'pg-workspace',
  'redis',
  'mongodb',
  'rabbitmq',
] as const;
