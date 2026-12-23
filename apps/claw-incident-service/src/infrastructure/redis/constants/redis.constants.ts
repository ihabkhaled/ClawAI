export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

// invariant(security): the ceiling on how long a refused limiter may hold a request; the client is built before settings can be read. It is the highest value `incident.limiterTimeoutMs` allows, so that setting decides
export const REDIS_COMMAND_TIMEOUT_MS = 2000;
