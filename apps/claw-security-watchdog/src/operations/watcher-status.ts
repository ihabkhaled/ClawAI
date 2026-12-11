import type { WatcherSnapshot } from '../self-protection/watcher-heartbeats';
import {
  OPERATION_JOB_INTERVAL_MS,
  OPERATION_JOBS,
  type OperationJob,
  type OperationJobStatus,
} from './job-status';

export interface WatcherStatusRow {
  /** A dashboard domain, or the name of a scheduled job. */
  name: string;
  state: 'active' | 'idle' | 'silenced';
  reason: string | null;
  message: string;
  lastReportAt: string | null;
}

export interface WatcherStatusSummary {
  /** Every watcher and job is alive and has something to read. */
  allReporting: boolean;
  total: number;
  reporting: number;
  /** The ones that are not, silent ones first. */
  problems: WatcherStatusRow[];
}

/** A job this late has missed several runs. */
const MISSED_RUNS = 3;
/** Added to the allowance so a one-minute job is not called silent over a slow pass. */
const SLACK_MS = 5 * 60_000;

function jobRow(
  job: OperationJob,
  status: OperationJobStatus | undefined,
  now: Date,
  uptimeMs: number,
): WatcherStatusRow {
  if (status === undefined) {
    const starting = uptimeMs < SLACK_MS;
    return {
      name: job,
      state: starting ? 'idle' : 'silenced',
      reason: starting ? 'starting' : 'never-reported',
      message: starting ? 'Starting.' : 'Has not run since the service started.',
      lastReportAt: null,
    };
  }
  // eslint-disable-next-line security/detect-object-injection -- `job` is a closed union.
  const allowed = OPERATION_JOB_INTERVAL_MS[job] * MISSED_RUNS + SLACK_MS;
  const late = now.getTime() - status.at.getTime() > allowed;
  return {
    name: job,
    state: late ? 'silenced' : status.state,
    reason: late ? 'heartbeat-stale' : status.reason,
    message: late ? 'Stopped running.' : status.message,
    lastReportAt: status.at.toISOString(),
  };
}

/** One answer to "is everything watching?": the watchers' heartbeats plus the scheduled jobs. */
export function summariseWatcherStatus(
  watchers: readonly WatcherSnapshot[],
  jobs: ReadonlyMap<OperationJob, OperationJobStatus>,
  now: Date,
  uptimeMs: number,
): WatcherStatusSummary {
  const rows: WatcherStatusRow[] = [
    ...watchers.map((watcher) => ({
      name: watcher.domain,
      state: watcher.state,
      reason: watcher.reason,
      message: watcher.message,
      lastReportAt: watcher.lastHeartbeatAt?.toISOString() ?? null,
    })),
    ...OPERATION_JOBS.map((job) => jobRow(job, jobs.get(job), now, uptimeMs)),
  ];
  const problems = rows
    .filter((row) => row.state !== 'active')
    .sort((left, right) => Number(right.state === 'silenced') - Number(left.state === 'silenced'));
  return {
    allReporting: problems.length === 0,
    total: rows.length,
    reporting: rows.length - problems.length,
    problems,
  };
}
