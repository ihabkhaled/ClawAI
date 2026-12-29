// Decides, when an alert is raised, whether its log lines will be saved, and notes what to look
// for. Only ids, times and the source address are kept here, never the event itself.
import { isIP } from 'node:net';

import type { WatchdogAlertRecordDocument, WatchdogEvent } from '../alerting/types/alerting.types';
import { HOUR_MS, LOG_SERVICES, MAX_EVENT_AGE_MS, REQUEST_ID_PATTERN } from './evidence.constants';
import type {
  AlertEvidenceDocument,
  EvidenceLimits,
  EvidenceReason,
  EvidenceStorePort,
} from './evidence.types';

/** What the alert store says about this occurrence: a new, a repeated or a reopened one. */
export interface EvidenceOccurrence {
  created: boolean;
  reopened: boolean;
}

export type EvidenceRequester = (
  alert: WatchdogAlertRecordDocument,
  event: WatchdogEvent,
  occurrence: EvidenceOccurrence,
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

/** The take times of the last hour, oldest first, so the cap sees every take the row stood for. */
function recentTakes(earlier: Date[], takeAt: Date): Date[] {
  const from = takeAt.getTime() - HOUR_MS;
  return [...earlier, takeAt]
    .filter((at) => at.getTime() >= from)
    .sort((left, right) => left.getTime() - right.getTime());
}

/** Why a take is refused, or null when it is taken. */
function refusalOf(tooOld: boolean, pastCap: boolean): EvidenceReason | null {
  if (tooOld) return 'too-old';
  if (pastCap) return 'hourly-cap';
  return null;
}

/**
 * The takes a reopen carries over. A row written before `takenAt` counts its `createdAt`, unless it
 * was refused.
 */
function earlierTakes(previous: AlertEvidenceDocument | null): Date[] {
  if (previous === null) return [];
  if (previous.takenAt !== undefined) return previous.takenAt;
  return previous.state === 'skipped' ? [] : [previous.createdAt];
}

export function createEvidenceRequester(
  store: EvidenceStorePort,
  limits: () => Promise<EvidenceLimits>,
  now: () => Date = () => new Date(),
): EvidenceRequester {
  // One count-then-write at a time so alerts arriving together cannot all pass the cap. A failed
  // call is swallowed so it never blocks the queue. The watchdog is a single process.
  let queue: Promise<void> = Promise.resolve();

  return async (alert, event, occurrence) => {
    // A plain repeat of an open alert keeps the snapshot it already has.
    if (!occurrence.created && !occurrence.reopened) return;
    if (!wantsEvidence(alert)) return;
    const run = queue.then(async () => {
      const current = await limits();
      const eventAt = new Date(event.detectedAt);
      if (!current.enabled || Number.isNaN(eventAt.getTime())) return;
      const createdAt = now();
      const previous = occurrence.created ? null : await store.find(alert._id);
      const earlier = earlierTakes(previous);
      const pastCap =
        (await store.countSince(new Date(createdAt.getTime() - HOUR_MS))) >= current.maxPerHour;
      const tooOld = createdAt.getTime() - eventAt.getTime() > MAX_EVENT_AGE_MS;
      const refusedBy = refusalOf(tooOld, pastCap);
      // A refused retake writes nothing over a snapshot that was taken or is still queued: an empty
      // skipped row would erase saved evidence.
      if (refusedBy !== null && previous !== null && previous.state !== 'skipped') return;
      const takenAt = refusedBy === null ? recentTakes(earlier, createdAt) : earlier;
      const document: AlertEvidenceDocument = {
        _id: alert._id,
        take: (previous?.take ?? 0) + 1,
        takenAt,
        state: refusedBy === null ? 'pending' : 'skipped',
        reason: refusedBy,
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
      // A new alert inserts; a reopen replaces the row even mid-collection, and that run's own
      // finish is matched on its now-gone claim, so its late result is dropped.
      if (occurrence.created) {
        await store.insert(document);
        return;
      }
      await store.replace(document);
    });
    queue = run.catch(() => undefined);
    return run;
  };
}
