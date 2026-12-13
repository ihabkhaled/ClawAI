// The call plan the estimate assumes for the user's picks is the contract
// contracts/constants/highlight-model-call.constants.ts. Since 2026-12-13 the estimate also holds the
// platform-paid calls of the quality wave (clip research, caption correction, a clip heard again and the
// sweep's added sheets); the rest of the vision chain's sheet viewing stays in the plan's per-minute fee.

/** The high value adds one call in every this many, for repairs and retries. */
export const HIGHLIGHT_ESTIMATE_RETRY_ONE_IN = 4;
