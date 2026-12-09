/** Docker's own container lifecycle states, normalized to lower case. */
export type ContainerState =
  'running' | 'restarting' | 'exited' | 'created' | 'paused' | 'dead' | 'unknown';

export type ContainerHealth = 'healthy' | 'unhealthy' | 'starting' | 'none';

export interface ContainerMount {
  source: string;
  destination: string;
  rw: boolean;
}

/** One container from the host collector's `docker.json`, normalized for the detectors. */
export interface ContainerSummary {
  id: string;
  /** Container name without the leading "/". */
  name: string;
  /** The compose service this container belongs to, resolved from its name against the known list. */
  composeService: string;
  image: string;
  state: ContainerState;
  /** Raw human-readable status, e.g. "Up 2 hours". */
  status: string;
  health: ContainerHealth;
  /** Docker's restart counter (resets only when the container is recreated). */
  restartCount: number;
  oomKilled: boolean;
  exitCode: number | null;
  startedAt: Date | null;
  privileged: boolean;
  networkMode: string;
  /** The configured `user` ("", "0", "0:0", "nestjs", ...). */
  user: string;
  /** True when `user` resolves to root (uid 0). */
  runningAsRoot: boolean;
  ports: string[];
  mounts: ContainerMount[];
}

export type ContainerFindingKind =
  | 'unknown-container'
  | 'root-process'
  | 'privileged-container'
  | 'host-network'
  | 'docker-socket-mount'
  | 'host-root-mount'
  | 'sensitive-mount'
  | 'unexpected-image'
  | 'crash-loop'
  | 'oom-killed'
  | 'unhealthy'
  | 'not-running'
  | 'container-missing';

/** One anomaly a detector found for one container, before it becomes a `WatchdogEvent`. */
export interface ContainerFinding {
  kind: ContainerFindingKind;
  /** 'confirmed-threat' for an unknown container or an escape-grade setting; otherwise 'suspicious'. */
  severity: 'suspicious' | 'confirmed-threat';
  containerId: string;
  containerName: string;
  composeService: string;
  /** Same condition, same key: a sustained finding is reported once while it persists. */
  dedupeKey: string;
  summary: string;
  evidence: Record<string, unknown>;
}
