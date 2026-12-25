// invariant(wire): the most auth-service accepts as a tool fee on reserve and finalize ($100)
export const PAYG_TOOL_COST_MICRO_USD_MAX = 100_000_000;

// invariant(wire): how long after a UTC month starts a cost refused as out of period is kept and sent again,
// because auth-service's clock may still be in the month before
export const PAYG_MONTH_EDGE_GRACE_MS = 300_000;

/** The reasons auth may name for an unmetered reply; anything else reads as not billed. */
export const PAYG_KNOWN_UNMETERED_REASONS = [
  'NOT_PAYG',
  'METERING_DISABLED',
  'ADMIN_BYPASS',
  'ALREADY_CHARGED',
  'METER_UNAVAILABLE_EXEMPT',
] as const;
