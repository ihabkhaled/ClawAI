import { getWatchdogEventsCollection } from '../../shared/mongo-client.js';

import type { WatchdogDomain, WatchdogEvent } from '../../shared/event-bus.js';
import type { WatchdogEventRepository, WatchdogEventSummary } from './types.js';

function toSummary(event: WatchdogEvent): WatchdogEventSummary {
  return {
    domain: event.domain,
    severity: event.severity,
    source: event.source,
    detectedAt: event.detectedAt,
    summary: event.summary,
  };
}

/**
 * Read-only `WatchdogEventRepository` over the shared `watchdog_events`
 * collection (`src/shared/mongo-client.ts`) — this watcher never opens its
 * own Mongo connection or writes to this collection; `emitWatchdogEvent`
 * from `src/shared/event-bus.ts` is the only writer.
 *
 * `detectedAt` is stored as an ISO-8601 UTC string, which sorts
 * lexicographically the same as chronologically, so a plain string `$gte`
 * comparison against another ISO string is correct.
 */
export class MongoWatchdogEventRepository implements WatchdogEventRepository {
  async findRecent(options: {
    sinceMs: number;
    excludeDomain?: WatchdogDomain;
  }): Promise<WatchdogEventSummary[]> {
    const collection = await getWatchdogEventsCollection<WatchdogEvent>();
    const sinceIso = new Date(options.sinceMs).toISOString();
    const documents =
      options.excludeDomain === undefined
        ? await collection.find({ detectedAt: { $gte: sinceIso } }).toArray()
        : await collection
            .find({ detectedAt: { $gte: sinceIso }, domain: { $ne: options.excludeDomain } })
            .toArray();
    return documents.map(toSummary);
  }
}
