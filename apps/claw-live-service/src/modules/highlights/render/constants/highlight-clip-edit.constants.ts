// The worker's loop over queued re-cuts (ADR-280).

export const HIGHLIGHT_CLIP_EDIT_POLL_MS = 3000;
export const HIGHLIGHT_CLIP_EDIT_LEASE_MS = 60_000;
export const HIGHLIGHT_CLIP_EDIT_RENEW_MS = 15_000;
/** A re-cut that failed or lost its worker this many times is given up. */
export const HIGHLIGHT_CLIP_EDIT_MAX_ATTEMPTS = 3;
export const HIGHLIGHT_CLIP_EDIT_SHUTDOWN_WAIT_MS = 10_000;
