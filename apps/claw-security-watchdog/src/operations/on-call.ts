/** What needs a person now, and nothing else: the data behind the phone "on call" view. */
import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../alerting/constants/alerting.constants';
import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertSummary,
} from '../alerting/types/alerting.types';
import { toAlertSummary } from '../alerting/utilities/alert-record-mapper.utility';
import { isQuieted } from '../notify/mongo-notify-store';
import { getDatabase } from '../shared/mongo-client';
import { TRIAGE_COLLECTION } from '../triage/triage.constants';
import type { TriageDocument } from '../triage/triage.types';

const CANDIDATES = 200;
export const ON_CALL_SHOWN = 30;

export interface UrgentAlerts {
  /** Newest first, at most {@link ON_CALL_SHOWN}. */
  alerts: WatchdogAlertSummary[];
  /** All that need action (counted up to 200). */
  total: number;
}

export interface OnCallReader {
  urgentAlerts(now: Date): Promise<UrgentAlerts>;
}

/**
 * Open and urgent: high, or an attack that got content back. Not a monitoring gap (the watcher status
 * says that), not suppressed, not refused-at-the-edge noise.
 */
export const URGENT_ALERT_FILTER = {
  acknowledged: false,
  category: { $ne: 'monitoring-gap' as const },
  suppressed: { $ne: true },
  'campaign.noise': { $ne: true },
  $or: [
    { severity: 'high' as const },
    { outcome: 'served' as const },
    { 'outcomeCounts.served': { $gt: 0 } },
  ],
};

/** Drops the snoozed and resolved ones, the same way the alert messages do. */
export function selectUrgent(
  candidates: readonly WatchdogAlertRecordDocument[],
  triage: readonly TriageDocument[],
  now: Date,
): UrgentAlerts {
  const byId = new Map(triage.map((document) => [document._id, document]));
  const open = candidates.filter((alert) => !isQuieted(alert, byId.get(alert._id), now));
  return { alerts: open.slice(0, ON_CALL_SHOWN).map(toAlertSummary), total: open.length };
}

export const mongoOnCallReader: OnCallReader = {
  async urgentAlerts(now) {
    const database = await getDatabase();
    const candidates = await database
      .collection<WatchdogAlertRecordDocument>(WATCHDOG_ALERTS_OWN_COLLECTION)
      .find(URGENT_ALERT_FILTER, { maxTimeMS: 15_000 })
      .sort({ lastSeenAt: -1, createdAt: -1 })
      .limit(CANDIDATES)
      .toArray();
    const triage = await database
      .collection<TriageDocument>(TRIAGE_COLLECTION)
      .find({ _id: { $in: candidates.map((alert) => alert._id) } })
      .toArray();
    return selectUrgent(candidates, triage, now);
  },
};
