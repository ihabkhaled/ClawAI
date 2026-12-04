// The scan of an upload above clamd's own stream limit (ADR-272). Code constants: they are properties of the
// scanner and of the safety rule, never product settings.

/** One window. Below clamd's 2,147,483,645, which leaves room for what it unpacks inside a window. */
export const HIGHLIGHT_SCAN_WINDOW_BYTES = 1536n * 1024n * 1024n;
/** What two neighbouring windows share, so content on a boundary is whole in one of them. */
export const HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES = 256n * 1024n * 1024n;
/** The extra wait every window after the first earns: above the client's own wait for one window (about 15 min). */
export const HIGHLIGHT_SCAN_WINDOW_ALLOWANCE_MS = 20 * 60_000;
/** The largest upload the policy may allow: 16 windows, and the 4 MiB chunk protocol holds it. */
export const HIGHLIGHT_UPLOAD_HARD_MAX_BYTES = 20 * 1024 ** 3;
