/** A small fixed pool so one run never floods the egress guard. */
export const PLATFORM_PROBE_POOL_SIZE = 4;

/** What a server's refusal says when it wants a sign-in first (the probe's own detail, never shown to a user). */
export const SIGN_IN_DETAIL = /^http (401|403)$/;
