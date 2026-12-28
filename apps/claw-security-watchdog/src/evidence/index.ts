import { logger } from '../shared/logger';
import { collectDueEvidence } from './evidence-collector';
import { createEvidenceLimitsReader } from './evidence-limits';
import { createEvidenceRequester } from './evidence-request';
import { MongoEvidenceSettingsStore } from './evidence-settings.store';
import { MongoEvidenceStore } from './evidence-store';
import { readLogEvidence } from './evidence-view';
import { COLLECT_TICK_MS } from './evidence.constants';
import { loadWindowRead } from './evidence.config';
import type { LogEvidenceView } from './evidence.types';

export const evidenceStore = new MongoEvidenceStore();
export const evidenceSettingsStore = new MongoEvidenceSettingsStore();
export const evidenceLimits = createEvidenceLimitsReader(evidenceSettingsStore);
export const requestEvidence = createEvidenceRequester(evidenceStore, evidenceLimits);
export const viewLogEvidence = (alertId: string): Promise<LogEvidenceView> =>
  readLogEvidence(alertId, evidenceStore);

/** Looks for due snapshots on a timer; one pass at a time. */
export function start(): void {
  const dependencies = {
    store: evidenceStore,
    limits: evidenceLimits,
    read: loadWindowRead(),
    now: () => new Date(),
  };
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    void collectDueEvidence(dependencies)
      .catch((error: unknown) => {
        logger.warn({ error: (error as Error).message }, 'evidence collection failed');
      })
      .finally(() => {
        running = false;
      });
  }, COLLECT_TICK_MS);
}
