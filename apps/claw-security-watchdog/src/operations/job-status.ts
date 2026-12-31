/**
 * What the scheduled operations jobs (ADR-284) say about themselves, so the watcher status can
 * name one that stopped. In memory, like the watcher heartbeat registry.
 */
export const OPERATION_JOB_INTERVAL_MS = {
  'exposure-check': 6 * 3_600_000,
  'deployment-markers': 60_000,
  'exploit-watch': 15 * 60_000,
  // invariant(wire): one read a minute of Prometheus on the compose network, like the other job cadences here.
  'metric-alerts': 60_000,
} as const;

export type OperationJob = keyof typeof OPERATION_JOB_INTERVAL_MS;

export const OPERATION_JOBS = Object.keys(OPERATION_JOB_INTERVAL_MS) as OperationJob[];

export interface OperationJobStatus {
  state: 'active' | 'idle';
  reason: string | null;
  message: string;
  at: Date;
}

const statuses = new Map<OperationJob, OperationJobStatus>();

export function reportJobActive(job: OperationJob, message: string, at: Date = new Date()): void {
  statuses.set(job, { state: 'active', reason: null, message, at });
}

export function reportJobIdle(
  job: OperationJob,
  reason: string,
  message: string,
  at: Date = new Date(),
): void {
  statuses.set(job, { state: 'idle', reason, message, at });
}

export function readJobStatuses(): ReadonlyMap<OperationJob, OperationJobStatus> {
  return statuses;
}

export function resetJobStatuses(): void {
  statuses.clear();
}
