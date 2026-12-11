import { randomUUID } from 'node:crypto';
import type { WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { getDatabase } from '../../shared/mongo-client';
import { EXPOSURE_COLLECTION, EXPOSURE_DOMAIN } from './exposure.constants';
import { runExposureCheck } from './exposure-check';
import type {
  ExposureIssue,
  ExposureProbes,
  ExposureReport,
  ExposureStore,
} from './exposure.types';

interface StoredReport extends ExposureReport {
  _id: 'latest';
}

export const mongoExposureStore: ExposureStore = {
  async load() {
    const found = await (
      await getDatabase()
    )
      .collection<StoredReport>(EXPOSURE_COLLECTION)
      .findOne({ _id: 'latest' }, { projection: { _id: 0 } });
    return found;
  },
  async save(report) {
    await (
      await getDatabase()
    )
      .collection<StoredReport>(EXPOSURE_COLLECTION)
      .replaceOne({ _id: 'latest' }, report, { upsert: true });
  },
};

export interface ExposureDiff {
  opened: ExposureIssue[];
  fixed: ExposureIssue[];
  /** What is wrong now: this run's issues plus earlier ones in parts that could not be checked. */
  current: ExposureIssue[];
}

export function diffExposure(
  previous: ExposureReport | null,
  report: ExposureReport,
): ExposureDiff {
  const before = previous?.hostname === report.hostname ? previous.issues : [];
  const known = new Set(before.map((issue) => issue.id));
  const found = new Set(report.issues.map((issue) => issue.id));
  const missing = before.filter((issue) => !found.has(issue.id));
  // "Unreachable" is disproved by any run that reached the host, whatever else it could not check.
  const unchecked = (issue: ExposureIssue): boolean =>
    issue.kind === 'exposure-unreachable'
      ? report.openPorts.length === 0
      : report.inconclusive.includes(issue.category);
  const carried = missing.filter(unchecked);
  return {
    opened: report.issues.filter((issue) => !known.has(issue.id)),
    fixed: missing.filter((issue) => !unchecked(issue)),
    current: [...report.issues, ...carried],
  };
}

function toEvent(
  hostname: string,
  at: string,
  severity: WatchdogEvent['severity'],
  summary: string,
  rawEvidence: Record<string, unknown>,
): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: EXPOSURE_DOMAIN,
    severity,
    source: hostname,
    detectedAt: at,
    summary,
    rawEvidence,
  };
}

export interface ExposureJobDeps {
  hostname: string;
  probes: ExposureProbes;
  store: ExposureStore;
  emit: (event: WatchdogEvent) => void;
  now: () => Date;
}

/** One check; an event only for what changed since the last one. */
export async function runExposureJob(deps: ExposureJobDeps): Promise<ExposureReport> {
  const report = await runExposureCheck(deps.hostname, deps.probes, deps.now());
  // A history that cannot be read is empty: everything wrong is reported again, never learned silently.
  const previous = await deps.store.load().catch((error: unknown) => {
    logger.warn({ error: (error as Error).message }, 'exposure check: earlier result unreadable');
    return null;
  });
  const diff = diffExposure(previous, report);
  for (const issue of diff.opened) {
    deps.emit(
      toEvent(report.hostname, report.checkedAt, issue.severity, issue.summary, {
        kind: issue.kind,
        subject: issue.subject,
      }),
    );
  }
  for (const issue of diff.fixed) {
    deps.emit(
      toEvent(report.hostname, report.checkedAt, 'info', `Fixed: ${issue.summary}`, {
        kind: 'exposure-fixed',
        subject: issue.subject,
      }),
    );
  }
  const stored = { ...report, issues: diff.current, tls: report.tls ?? previous?.tls ?? null };
  await deps.store.save(stored);
  return stored;
}
