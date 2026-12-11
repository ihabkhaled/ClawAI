/** The broker redelivers within minutes of a restart; claims are kept far longer, then pruned. */
export const TURN_CHARGE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** The error a turn ends with when it would start a second generation after a restart. */
export const TURN_INTERRUPTED_CODE = 'RUN_INTERRUPTED';
