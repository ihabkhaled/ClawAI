// Presentational formatters for live-stream metrics. Pure; the surrounding labels come from
// translation keys, and times go through `format-duration.utility.ts` (Intl).

export function formatTokensPerSecond(tps: number | undefined): string | null {
  if (tps === undefined || !Number.isFinite(tps)) {
    return null;
  }
  return `${tps.toFixed(1)} tok/s`;
}

export function formatStreamTokens(count: number | undefined): string | null {
  if (count === undefined) {
    return null;
  }
  return count.toLocaleString();
}

// Returns a formatted cost string, or null when cost is genuinely unavailable
// so the UI can show "cost unavailable" instead of a misleading $0.
export function formatCostUsd(costUsd: number | undefined, available: boolean): string | null {
  if (!available || costUsd === undefined) {
    return null;
  }
  if (costUsd === 0) {
    return '$0.00';
  }
  if (costUsd < 0.01) {
    return `$${costUsd.toFixed(4)}`;
  }
  return `$${costUsd.toFixed(3)}`;
}
