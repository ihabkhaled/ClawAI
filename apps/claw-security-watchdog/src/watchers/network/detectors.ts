import type { JailStatus } from './fail2ban-client';
import type { EgressAllowRule, OutboundConnection } from './types';

export interface PortAnomaly {
  port: number;
}

/** Any publicly-listening port not on the expected allow-list is an anomaly. */
export function detectUnexpectedPorts(
  openPorts: readonly number[],
  expectedPorts: readonly number[],
): PortAnomaly[] {
  const expected = new Set(expectedPorts);
  return openPorts.filter((port) => !expected.has(port)).map((port) => ({ port }));
}

/** Per-jail cumulative ban count at the time of a snapshot (`totalBanned`, monotonic). */
export type BanCounts = Record<string, number>;

export function toBanCounts(statuses: readonly JailStatus[]): BanCounts {
  const counts: BanCounts = {};
  for (const status of statuses) {
    counts[status.jail] = status.totalBanned;
  }
  return counts;
}

export interface BanSpike {
  /** Total new bans across every jail since the previous snapshot. */
  totalDelta: number;
  /** New bans per jail since the previous snapshot (only jails with a positive delta). */
  byJail: Record<string, number>;
}

/**
 * Compares two `totalBanned` snapshots and reports a spike once the combined new-ban
 * count across jails reaches `threshold`. `totalBanned` is monotonic per jail (it never
 * decreases when a ban expires), so this only ever counts genuinely new bans — a possible
 * sign of a coordinated attack. Returns `null` on the very first check (no previous
 * snapshot to compare against) or when the delta stays under `threshold`.
 */
export function detectBanSpike(
  previous: BanCounts | undefined,
  current: BanCounts,
  threshold: number,
): BanSpike | null {
  if (!previous) {
    return null;
  }
  const byJail: Record<string, number> = {};
  let totalDelta = 0;
  for (const [jail, count] of Object.entries(current)) {
    // `jail` only ever comes from `Object.entries(current)`, i.e. this host's own fail2ban jail
    // names collected locally by this watcher — never a user/network-supplied key.
    // eslint-disable-next-line security/detect-object-injection
    const delta = count - (previous[jail] ?? 0);
    if (delta > 0) {
      // eslint-disable-next-line security/detect-object-injection
      byJail[jail] = delta;
      totalDelta += delta;
    }
  }
  if (totalDelta < threshold) {
    return null;
  }
  return { totalDelta, byJail };
}

export function isEgressAllowed(
  containerName: string,
  allowList: readonly EgressAllowRule[],
): boolean {
  return allowList.some((rule) => containerName.includes(rule.containerPattern));
}

/** Every outbound connection whose container is not on the egress allow-list. */
export function detectOutboundAnomalies(
  connections: readonly OutboundConnection[],
  allowList: readonly EgressAllowRule[],
): OutboundConnection[] {
  return connections.filter((connection) => !isEgressAllowed(connection.containerName, allowList));
}
