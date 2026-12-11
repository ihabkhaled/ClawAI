export const MIN_CHAIN_STEPS = 2;
export const MAX_CHAIN_STEPS = 5;
// The primary model (picked above the builder) is step 1, so the builder holds one fewer.
export const MAX_ADDITIONAL_CHAIN_STEPS = MAX_CHAIN_STEPS - 1;
export const ESCALATION_POLL_INTERVAL_MS = 3000;
export const ESCALATION_POLL_MESSAGES_LIMIT = 50;
export const DEFAULT_QUALITY_THRESHOLD = 0.6;
export const MAX_ESCALATION_POLL_COUNT = 60;
