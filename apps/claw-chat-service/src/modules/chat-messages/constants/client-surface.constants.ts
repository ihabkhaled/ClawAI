/** Redis: the app that sent the turn whose user message id follows. */
export const TURN_CLIENT_KEY_PREFIX = 'chat:turn-client:';

/** Longer than any run lives; the same lifetime as the zero-retention markers. */
export const TURN_CLIENT_TTL_SECONDS = 24 * 60 * 60;

/**
 * The longest a send or a routed answer waits for the saved app. The main Redis
 * client queues forever during an outage, and a statistic must not hold a turn.
 */
export const TURN_CLIENT_REDIS_TIMEOUT_MS = 250;

/** The `tokenContext` of a coding-agent model call's usage event (audit usage and tracing). */
export const AGENT_USAGE_EVENT_CONTEXT = 'CODING_AGENT';

/** The coding agent's version, when it sends one. Analytics only, like the client name. */
export const CLIENT_VERSION_HEADER = 'x-claw-client-version';
