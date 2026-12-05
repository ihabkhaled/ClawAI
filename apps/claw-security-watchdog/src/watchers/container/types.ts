/** Docker's own container lifecycle states, normalized to lower case. */
export type ContainerState =
  'running' | 'restarting' | 'exited' | 'created' | 'paused' | 'dead' | 'unknown';

/**
 * One container's point-in-time snapshot, already normalized by a
 * `ContainerInspector` implementation so every detector is free of any
 * Docker-CLI/dockerode-specific parsing.
 */
export interface ContainerSummary {
  /** Full container ID as Docker reports it. */
  id: string;
  /** Container name, without the leading "/" Docker's API prefixes it with. */
  name: string;
  /**
   * The compose service this container belongs to — from the
   * `com.docker.compose.service` label when present, else derived from the
   * container name. Matched against the known-service allow-list.
   */
  composeService: string;
  image: string;
  state: ContainerState;
  /** Raw human-readable status string, e.g. "Up 2 hours" / "Restarting (1) 5 seconds ago". */
  status: string;
  /** Docker's own restart counter for this container (resets only when the container is removed/recreated). */
  restartCount: number;
  startedAt: Date | null;
  /** The effective `user` the container was configured/run with (e.g. "", "0", "0:0", "nestjs"). */
  user: string;
  /** True when `user` resolves to root (uid 0). */
  runningAsRoot: boolean;
  /** Instantaneous CPU usage percent (Docker's own "CPUPerc", not normalized per core). */
  cpuPercent: number;
  memUsageBytes: number;
  memLimitBytes: number;
}

/** Abstraction over however containers are actually inspected (dockerode, the `docker` CLI, ...). */
export interface ContainerInspector {
  /** Returns a snapshot of every container Docker currently knows about (running or not). */
  listContainers(): Promise<ContainerSummary[]>;
}

export type ContainerFindingKind =
  'crash-loop' | 'root-process' | 'resource-spike' | 'unknown-container';

/** One anomaly a detector found for one container, before it becomes a `WatchdogEvent`. */
export interface ContainerFinding {
  kind: ContainerFindingKind;
  /** 'confirmed-threat' only for an unexpected/unknown container; every other kind is 'suspicious'. */
  severity: 'suspicious' | 'confirmed-threat';
  containerId: string;
  containerName: string;
  composeService: string;
  summary: string;
  evidence: unknown;
}
