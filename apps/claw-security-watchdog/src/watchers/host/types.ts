export interface HostDisk {
  mount: string;
  usedPercent: number;
}

export interface HostLogin {
  user: string;
  from: string;
}

/** `host.json` as the collector writes it, normalized (missing fields become safe zero values). */
export interface HostSnapshot {
  disk: HostDisk[];
  memoryUsedPercent: number | null;
  /** [1m, 5m, 15m]; null when the collector did not send three numbers. */
  load: [number, number, number] | null;
  cpuCount: number;
  failedUnits: string[];
  rebootRequired: boolean;
  securityUpdates: number;
  uptimeSeconds: number | null;
  loggedInUsers: HostLogin[];
}

/**
 * One host finding. `severity` is the watchdog severity; `level` is the class the finding is
 * meant to land in on the dashboard (low | medium | high), carried in the evidence so the
 * severity mapper does not have to guess from the kind.
 */
export interface HostFinding {
  kind: HostFindingKind;
  severity: 'info' | 'suspicious' | 'confirmed-threat';
  level: 'low' | 'medium' | 'high';
  /** Stable key: the same condition keeps the same key while it persists (reported once). */
  dedupeKey: string;
  summary: string;
  evidence: Record<string, unknown>;
}

export type HostFindingKind =
  | 'host-disk-high'
  | 'host-memory-high'
  | 'host-load-high'
  | 'host-failed-units'
  | 'host-reboot-required'
  | 'host-security-updates'
  | 'host-ssh-login';
