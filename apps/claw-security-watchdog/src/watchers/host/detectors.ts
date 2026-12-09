import type { HostFinding, HostSnapshot } from './types';

export interface HostThresholds {
  diskMediumPercent: number;
  diskHighPercent: number;
  memoryPercent: number;
  loadPerCpuFactor: number;
}

/** Disk >= medium threshold is medium, >= high threshold is high; one finding per mount and tier. */
export function detectDisk(snapshot: HostSnapshot, thresholds: HostThresholds): HostFinding[] {
  const findings: HostFinding[] = [];
  for (const disk of snapshot.disk) {
    if (disk.usedPercent >= thresholds.diskHighPercent) {
      findings.push({
        kind: 'host-disk-high',
        severity: 'confirmed-threat',
        level: 'high',
        dedupeKey: `disk:${disk.mount}:high`,
        summary: `Disk ${disk.mount} is ${disk.usedPercent}% full (high threshold ${thresholds.diskHighPercent}%).`,
        evidence: { mount: disk.mount, usedPercent: disk.usedPercent },
      });
    } else if (disk.usedPercent >= thresholds.diskMediumPercent) {
      findings.push({
        kind: 'host-disk-high',
        severity: 'suspicious',
        level: 'medium',
        dedupeKey: `disk:${disk.mount}:medium`,
        summary: `Disk ${disk.mount} is ${disk.usedPercent}% full (threshold ${thresholds.diskMediumPercent}%).`,
        evidence: { mount: disk.mount, usedPercent: disk.usedPercent },
      });
    }
  }
  return findings;
}

export function detectMemory(snapshot: HostSnapshot, thresholds: HostThresholds): HostFinding[] {
  const used = snapshot.memoryUsedPercent;
  if (used === null || used < thresholds.memoryPercent) return [];
  return [
    {
      kind: 'host-memory-high',
      severity: 'suspicious',
      level: 'medium',
      dedupeKey: 'memory',
      summary: `Host memory is ${used}% used (threshold ${thresholds.memoryPercent}%).`,
      evidence: { usedPercent: used },
    },
  ];
}

/** The 5-minute load average above `cpuCount * factor`. */
export function detectLoad(snapshot: HostSnapshot, thresholds: HostThresholds): HostFinding[] {
  if (snapshot.load === null) return [];
  const limit = snapshot.cpuCount * thresholds.loadPerCpuFactor;
  const fiveMinutes = snapshot.load[1];
  if (fiveMinutes <= limit) return [];
  return [
    {
      kind: 'host-load-high',
      severity: 'suspicious',
      level: 'medium',
      dedupeKey: 'load',
      summary: `Host 5-minute load ${fiveMinutes} is above ${limit} (${snapshot.cpuCount} CPUs x ${thresholds.loadPerCpuFactor}).`,
      evidence: { load: snapshot.load, cpuCount: snapshot.cpuCount, limit },
    },
  ];
}

/** Failed systemd units; the key includes the sorted unit list so a new failing unit re-reports. */
export function detectFailedUnits(snapshot: HostSnapshot): HostFinding[] {
  if (snapshot.failedUnits.length === 0) return [];
  const units = [...snapshot.failedUnits].sort();
  return [
    {
      kind: 'host-failed-units',
      severity: 'suspicious',
      level: 'medium',
      dedupeKey: `failed-units:${units.join(',')}`,
      summary: `Failed systemd units on the host: ${units.join(', ')}.`,
      evidence: { units },
    },
  ];
}

export function detectRebootRequired(snapshot: HostSnapshot): HostFinding[] {
  if (!snapshot.rebootRequired) return [];
  return [
    {
      kind: 'host-reboot-required',
      severity: 'info',
      level: 'low',
      dedupeKey: 'reboot-required',
      summary: 'The host needs a reboot to finish applying updates.',
      evidence: { uptimeSeconds: snapshot.uptimeSeconds },
    },
  ];
}

export function detectSecurityUpdates(snapshot: HostSnapshot): HostFinding[] {
  if (snapshot.securityUpdates <= 0) return [];
  return [
    {
      kind: 'host-security-updates',
      severity: 'info',
      level: 'low',
      dedupeKey: `security-updates:${snapshot.securityUpdates}`,
      summary: `${snapshot.securityUpdates} security update(s) are pending on the host.`,
      evidence: { securityUpdates: snapshot.securityUpdates },
    },
  ];
}

/** `user@from` identity of one login; local sessions have an empty source. */
export function loginKey(user: string, from: string): string {
  return `${user}@${from === '' ? 'local' : from}`;
}

/**
 * Logins whose `user@source` is not in the known set: "ssh login from x as y". The caller owns
 * the known set and decides what to learn; this function is pure.
 */
export function detectNewLogins(snapshot: HostSnapshot, known: ReadonlySet<string>): HostFinding[] {
  const seen = new Set<string>();
  const findings: HostFinding[] = [];
  for (const login of snapshot.loggedInUsers) {
    const key = loginKey(login.user, login.from);
    if (known.has(key) || seen.has(key)) continue;
    seen.add(key);
    const source = login.from === '' ? 'the local console' : login.from;
    findings.push({
      kind: 'host-ssh-login',
      severity: 'suspicious',
      level: 'medium',
      dedupeKey: `login:${key}`,
      summary: `ssh login from ${source} as ${login.user} (first time this source is seen).`,
      evidence: { user: login.user, from: login.from },
    });
  }
  return findings;
}

export function detectHostFindings(
  snapshot: HostSnapshot,
  thresholds: HostThresholds,
  knownLogins: ReadonlySet<string>,
): HostFinding[] {
  return [
    ...detectDisk(snapshot, thresholds),
    ...detectMemory(snapshot, thresholds),
    ...detectLoad(snapshot, thresholds),
    ...detectFailedUnits(snapshot),
    ...detectRebootRequired(snapshot),
    ...detectSecurityUpdates(snapshot),
    ...detectNewLogins(snapshot, knownLogins),
  ];
}
