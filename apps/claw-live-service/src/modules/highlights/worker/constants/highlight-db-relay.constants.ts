// The `highlight-db-relay` container (ADR-237): the highlight worker's one route to its database.
// The target is a constant on purpose: no variable, request or byte from the worker can point it at
// anything else.

export const HIGHLIGHT_DB_RELAY_TARGET_HOST = 'pg-live';
export const HIGHLIGHT_DB_RELAY_TARGET_PORT = 5432;
export const HIGHLIGHT_DB_RELAY_LISTEN_HOST = '0.0.0.0';
export const HIGHLIGHT_DB_RELAY_LISTEN_PORT = 5432;
/** Above the worker's connection pool; a flood from a taken-over worker stops here. */
export const HIGHLIGHT_DB_RELAY_MAX_CONNECTIONS = 32;
export const HIGHLIGHT_DB_RELAY_CONNECT_TIMEOUT_MS = 10_000;
/** Keeps an idle pooled connection from being dropped silently. */
export const HIGHLIGHT_DB_RELAY_KEEP_ALIVE_MS = 30_000;
