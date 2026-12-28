import { redactValue } from '../explorer/export-redact';
import { logger } from '../shared/logger';
import type { EvidenceStorePort, LogEvidenceView } from './evidence.types';

const EMPTY = { reason: null, collectedAt: null, truncated: false, rows: [] };

/** What the alert detail shows. A store failure is said, never thrown: the detail still answers. */
export async function readLogEvidence(
  alertId: string,
  store: EvidenceStorePort,
): Promise<LogEvidenceView> {
  try {
    const document = await store.find(alertId);
    if (document === null) return { ...EMPTY, state: 'not-taken' };
    return redactValue({
      state: document.state,
      reason: document.reason,
      collectedAt: document.collectedAt,
      truncated: document.truncated,
      rows: document.rows,
    }) as LogEvidenceView;
  } catch (error) {
    logger.warn({ error: (error as Error).message }, 'log evidence could not be read');
    return { ...EMPTY, state: 'unavailable', reason: 'store-error' };
  }
}
