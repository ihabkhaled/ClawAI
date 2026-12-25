// invariant(wire): the most auth-service accepts as a tool fee on reserve and finalize ($100)
export const PAYG_TOOL_COST_MICRO_USD_MAX = 100_000_000;

// invariant(wire): how long after a UTC month starts a cost refused as out of period is kept and sent again,
// because auth-service's clock may still be in the month before
export const PAYG_MONTH_EDGE_GRACE_MS = 300_000;
