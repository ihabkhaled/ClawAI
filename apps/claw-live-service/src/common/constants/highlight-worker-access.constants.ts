/**
 * What the Highlight worker may hold and how it reaches the rest (ADR-237). The worker decodes
 * untrusted media, so it gets one narrow credential of its own and nothing that opens anything else.
 */

/** The restricted Postgres role of the worker on `claw_live`. live-service creates and grants it. */
export const HIGHLIGHT_WORKER_DB_ROLE = 'claw_highlight_worker';
/** Domain separation: the database password is derived from the worker token, never the token. */
export const HIGHLIGHT_WORKER_DB_DERIVATION_INFO = 'claw:highlight-worker:postgres:v1';

/**
 * Variables the worker refuses to start with. Each one opens something the worker must never open;
 * a compose file that hands the shared `.env` to the worker again stops it at boot.
 */
export const HIGHLIGHT_WORKER_FORBIDDEN_ENV: readonly string[] = [
  'INTER_SERVICE_AUTH_TOKEN',
  'JWT_SECRET',
  'ENCRYPTION_KEY',
  'PAYMENT_TOKEN_ENCRYPTION_KEY',
  'PLUGIN_ENCRYPTION_KEY',
  'REDIS_URL',
  'REDIS_PASSWORD',
  'RABBITMQ_URL',
  'RABBITMQ_PASSWORD',
  'MONGO_PASSWORD',
  'PG_LIVE_PASSWORD',
  'PG_AUTH_PASSWORD',
  'ADMIN_PASSWORD',
  'AUTH_DATABASE_URL',
];
