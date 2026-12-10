import type { Document } from 'mongodb';

import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import { redactText } from '../explorer/export-redact';
import { ensureExplorerIndexes } from '../explorer/mongo-explorer';
import { FAIL2BAN_BAN_KIND } from '../explorer/severity.constants';
import { isAttackOutcome } from '../outcome/attack-outcome.constants';
import { getDatabase, getWatchdogEventsCollection } from '../shared/mongo-client';
import {
  ADDRESS_BAN_CAP,
  ADDRESS_COUNT_CAP,
  ADDRESS_KIND_CAP,
  ADDRESS_RECENT_CAP,
  ADDRESS_TEXT_CAP,
} from './ip-intel.constants';
import type { AddressActivity, AddressActivityReaderPort, CountedValue } from './ip-intel.types';

const OPTIONS = { maxTimeMS: 15_000 };

/** Stored text can carry what an attacker typed: redacted and capped on the way out. */
function safeText(value: unknown): string {
  return typeof value === 'string' ? redactText(value).slice(0, ADDRESS_TEXT_CAP) : '';
}

function evidenceOf(row: Document): Record<string, unknown> {
  return (row['rawEvidence'] ?? {}) as Record<string, unknown>;
}

function outcomeOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  // A stored value nobody recognises is `unknown`, which is never read as safe.
  return isAttackOutcome(value) ? value : 'unknown';
}

/** Counts per value, merged (two stored values can map to one), biggest first. */
function counted(rows: Document[], toValue: (id: unknown) => string): CountedValue[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const value = toValue(row['_id']);
    totals.set(value, (totals.get(value) ?? 0) + Number(row['count']));
  }
  return [...totals].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
}

/** Reads our own events and alerts about one address. Every read is capped. */
export class MongoAddressActivityReader implements AddressActivityReaderPort {
  async addressActivity(sources: string[]): Promise<AddressActivity> {
    await ensureExplorerIndexes();
    const events = await getWatchdogEventsCollection();
    const alerts = (await getDatabase()).collection(WATCHDOG_ALERTS_OWN_COLLECTION);
    const match = { source: { $in: sources } };
    const [total, recent, oldest, bans, outcomes, kinds] = await Promise.all([
      events.countDocuments(match, { limit: ADDRESS_COUNT_CAP, ...OPTIONS }),
      events.find(match, OPTIONS).sort({ detectedAt: -1 }).limit(ADDRESS_RECENT_CAP).toArray(),
      events.find(match, OPTIONS).sort({ detectedAt: 1 }).limit(1).toArray(),
      events
        .find({ ...match, 'rawEvidence.kind': FAIL2BAN_BAN_KIND }, OPTIONS)
        .sort({ detectedAt: -1 })
        .limit(ADDRESS_BAN_CAP)
        .toArray(),
      events
        .aggregate(
          [
            { $match: match },
            { $sort: { detectedAt: -1 } },
            { $limit: ADDRESS_COUNT_CAP },
            { $match: { 'rawEvidence.outcome': { $ne: null } } },
            { $group: { _id: '$rawEvidence.outcome', count: { $sum: 1 } } },
          ],
          OPTIONS,
        )
        .toArray(),
      alerts
        .aggregate(
          [
            { $match: match },
            { $limit: ADDRESS_COUNT_CAP },
            { $group: { _id: '$kind', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: ADDRESS_KIND_CAP },
          ],
          OPTIONS,
        )
        .toArray(),
    ]);
    const first = oldest[0]?.['detectedAt'];
    const last = recent[0]?.['detectedAt'];
    return {
      firstSeenAt: typeof first === 'string' ? first : null,
      lastSeenAt: typeof last === 'string' ? last : null,
      events: total,
      alertsByKind: counted(kinds, (id) => safeText(id) || 'unknown'),
      outcomes: counted(outcomes, (id) => outcomeOf(id) ?? 'unknown'),
      bans: bans.map((row) => ({
        at: String(row['detectedAt']),
        jail: safeText(evidenceOf(row)['jail']),
      })),
      recent: recent.map((row) => ({
        id: String(row['id']),
        detectedAt: String(row['detectedAt']),
        kind: safeText(evidenceOf(row)['kind']) || 'unknown',
        summary: safeText(row['summary']),
        outcome: outcomeOf(evidenceOf(row)['outcome']),
      })),
    };
  }
}
