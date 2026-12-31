// Takes each due snapshot: the request id across every service, then each involved service on its
// own (so a busy nginx cannot crowd the others out of one capped answer).
import {
  EDGE_SERVICE,
  ERROR_LEVELS,
  LOG_SERVICES,
  MAX_INVOLVED_SERVICES,
  MAX_PER_TICK,
  STALE_CLAIM_MS,
} from './evidence.constants';
import { selectRows } from './evidence-select';
import { EvidenceReadError } from './server-logs-window.client';
import type {
  AlertEvidenceDocument,
  EvidenceLimits,
  EvidenceReason,
  EvidenceRow,
  EvidenceStorePort,
  LogRow,
  WindowQuery,
  WindowRead,
  WindowResult,
} from './evidence.types';

export interface CollectorDependencies {
  store: EvidenceStorePort;
  limits: () => Promise<EvidenceLimits>;
  read: WindowRead | null;
  now: () => Date;
}

interface Gathered {
  rows: EvidenceRow[];
  reads: number;
  failures: EvidenceReason[];
  truncated: boolean;
}

function matchOf(row: LogRow, document: AlertEvidenceDocument): EvidenceRow['match'] | null {
  if (document.requestId !== null && row.requestId === document.requestId) return 'request-id';
  if (document.source !== null && row.ip === document.source) return 'source-address';
  return ERROR_LEVELS.has(row.level) ? 'service-error' : null;
}

async function attempt(gathered: Gathered, read: () => Promise<WindowResult>): Promise<LogRow[]> {
  gathered.reads += 1;
  try {
    const result = await read();
    gathered.truncated ||= result.truncated;
    return result.rows;
  } catch (error) {
    gathered.failures.push(
      error instanceof EvidenceReadError ? error.reason : 'service-unreachable',
    );
    return [];
  }
}

async function gather(
  document: AlertEvidenceDocument,
  limits: EvidenceLimits,
  read: WindowRead,
): Promise<Gathered> {
  const gathered: Gathered = { rows: [], reads: 0, failures: [], truncated: false };
  const reach = limits.windowSeconds * 1000;
  const window = {
    from: new Date(document.eventAt.getTime() - reach),
    to: new Date(document.eventAt.getTime() + reach),
  };
  const fetchRows = (query: Omit<WindowQuery, 'from' | 'to'>): Promise<LogRow[]> =>
    attempt(gathered, () => read({ ...window, ...query }, limits.timeoutSeconds * 1000));
  const { requestId } = document;
  const byRequest =
    requestId === null ? [] : await fetchRows({ services: [...LOG_SERVICES], requestId });
  gathered.rows.push(...byRequest.map((row) => ({ ...row, match: 'request-id' as const })));

  const involved = new Set([
    EDGE_SERVICE,
    ...(document.database === null ? [] : [document.database]),
    ...byRequest.map((row) => row.service),
  ]);
  for (const service of [...involved].slice(0, MAX_INVOLVED_SERVICES)) {
    for (const row of await fetchRows({ services: [service] })) {
      const match = matchOf(row, document);
      if (match !== null) gathered.rows.push({ ...row, match });
    }
  }
  return gathered;
}

async function collect(
  document: AlertEvidenceDocument,
  limits: EvidenceLimits,
  { read, store, now }: CollectorDependencies,
): Promise<void> {
  // The claim `claimDue` gave this run: a reopen that replaced the row makes `finish` miss it, so
  // a late result never overwrites the fresh snapshot.
  const { _id, claimedAt } = document;
  if (claimedAt === null) return;
  const finish = (patch: Partial<AlertEvidenceDocument>): Promise<void> =>
    store.finish(_id, claimedAt, patch);
  if (read === null) {
    await finish({ state: 'unavailable', reason: 'not-configured' });
    return;
  }
  const gathered = await gather(document, limits, read);
  const reason = gathered.failures[0] ?? null;
  if (gathered.failures.length === gathered.reads) {
    await finish({ state: 'unavailable', reason, collectedAt: now() });
    return;
  }
  const selected = selectRows(gathered.rows, limits.maxRows, limits.maxKilobytes * 1024);
  const truncated = selected.truncated || gathered.truncated;
  await finish({
    state: reason !== null || truncated ? 'partial' : 'collected',
    reason,
    rows: selected.rows,
    truncated,
    collectedAt: now(),
  });
}

export async function collectDueEvidence(dependencies: CollectorDependencies): Promise<void> {
  const limits = await dependencies.limits();
  const staleBefore = new Date(dependencies.now().getTime() - STALE_CLAIM_MS);
  await dependencies.store.abandonExhausted(staleBefore, limits.maxAttempts);
  for (let taken = 0; taken < MAX_PER_TICK; taken += 1) {
    const document = await dependencies.store.claimDue(
      dependencies.now(),
      staleBefore,
      limits.maxAttempts,
    );
    if (document === null) return;
    await collect(document, limits, dependencies);
  }
}
