/**
 * The idempotency key of a job's automatic uploads is this prefix and the job id. A request header
 * can never start with it (its pattern has no `/`), so the key alone says an upload is automatic.
 */
export const HIGHLIGHT_AUTO_KEY_PREFIX = 'auto/';
