// Decides, when an alert is raised, whether its log lines will be saved, and notes what to look
// for. Only ids, times and the source address are kept here, never the event itself.
import { isIP } from 'node:net';

import type { WatchdogAlertRecordDocument, WatchdogEvent } from '../alerting/types/alerting.types';
import { HOUR_MS, LOG_SERVICES, MAX_EVENT_AGE_MS, REQUEST_ID_PATTERN } from './evidence.constants';
import type { AlertEvidenceDocument, EvidenceLimits, EvidenceStorePort } from './evidence.types';

export type EvidenceRequester = (
  alert: WatchdogAlertRecordDocument,
  event: WatchdogEvent,
) => Promise<void>;

export function wantsEvidence(alert: WatchdogAlertRecordDocument): boolean {
  return (
    alert.severity === 'high' &&
    alert.category === 'threat' &&
    alert.campaign?.noise !== true &&
    alert.ownWorkActor === undefined &&
    alert.suppressed !== true
  );
}

function requestIdOf(event: WatchdogEvent): string | null {
  const evidence = event.rawEvidence['evidence'] as { requestId?: unknown } | null | undefined;
  const id = evidence?.requestId;
  return typeof id === 'string' && REQUEST_ID_PATTERN.test(id) ? id : null;
}

/** `host/claw_file_generations` is the container whose log label is `pg-file-generations`. */
function databaseServiceOf(event: WatchdogEvent): string | null {
  if (event.domain === 'db-redis') return 'redis';
  if (event.domain === 'db-mongo') return 'mongodb';
  const database = event.rawEvidence['database'];
  if (typeof database !== 'string') return null;
  const name = database.slice(database.lastIndexOf('/') + 1).replace(/^claw_/u, '');
  const service = `pg-${name.replaceAll('_', '-')}`;
  return LOG_SERVICES.includes(service) ? service : null;
}

export function createEvidenceRequester(
  store: EvidenceStorePort,
  limits: () => Promise<EvidenceLimits>,
  now: () => Date = () => new Date(),
): EvidenceRequester {
  // One count-then-insert at a time so alerts arriving together cannot all pass the cap. A failed
  // call is swallowed so it never blocks the queue. The watchdog is a single process.
  let queue: Promise<void> = Promise.resolve();

  return async (alert, event) => {
    if (!wantsEvidence(alert)) return;
    const run = queue.then(async () => {
      const current = await limits();
      const eventAt = new Date(event.detectedAt);
      if (!current.enabled || Number.isNaN(eventAt.getTime())) return;
      const createdAt = now();
      const document: AlertEvidenceDocument = {
        _id: alert._id,
        state: 'pending',
        reason: null,
        eventAt,
        dueAt: new Date(eventAt.getTime() + (current.windowSeconds + current.delaySeconds) * 1000),
        createdAt,
        claimedAt: null,
        collectedAt: null,
        requestId: requestIdOf(event),
        source: isIP(event.source) === 0 ? null : event.source,
        database: databaseServiceOf(event),
        attempts: 0,
        rows: [],
        truncated: false,
      };
      if (createdAt.getTime() - eventAt.getTime() > MAX_EVENT_AGE_MS) {
        await store.insert({ ...document, state: 'skipped', reason: 'too-old' });
      } else if (
        (await store.countSince(new Date(createdAt.getTime() - HOUR_MS))) >= current.maxPerHour
      ) {
        await store.insert({ ...document, state: 'skipped', reason: 'hourly-cap' });
      } else {
        await store.insert(document);
      }
    });
    queue = run.catch(() => undefined);
    return run;
  };
}
