import type { WatchdogAlertRecordDocument } from '../../../alerting/types/alerting.types';
import type {
  NotifyClockKey,
  NotifyStorePort,
  OpenAlertCounts,
  PeriodStats,
} from '../../notify.types';

export function periodStats(overrides: Partial<PeriodStats> = {}): PeriodStats {
  return {
    attackRequests: 212,
    addresses: 19,
    served: 0,
    needsReview: 0,
    banned: 3,
    topFamilies: [],
    servedRequests: [],
    monitoringGaps: 0,
    gapSummaries: [],
    ...overrides,
  };
}

export class FakeNotifyStore implements NotifyStorePort {
  readonly clocks = new Map<NotifyClockKey, Date>();
  stats = periodStats();
  open: OpenAlertCounts = { open: 0, openHigh: 0 };
  pendingServed = false;
  selfTestFailures = 0;
  readonly periods: { from: Date; to: Date }[] = [];
  failStats = false;
  reminders: WatchdogAlertRecordDocument[] = [];
  readonly claims: { notBefore: Date; notAfter: Date; limit: number }[] = [];

  async countSelfTestFailures(): Promise<number> {
    return this.selfTestFailures;
  }

  async readPeriodStats(from: Date, to: Date): Promise<PeriodStats> {
    this.periods.push({ from, to });
    if (this.failStats) throw new Error('mongo down');
    return this.stats;
  }

  async readOpenAlertCounts(): Promise<OpenAlertCounts> {
    return this.open;
  }

  async getLastSent(key: NotifyClockKey): Promise<Date | null> {
    return this.clocks.get(key) ?? null;
  }

  async setLastSent(key: NotifyClockKey, at: Date): Promise<void> {
    this.clocks.set(key, at);
  }

  async hasPendingServedAlert(): Promise<boolean> {
    return this.pendingServed;
  }

  /** Hands each queued alert out once, like the real claim. */
  async claimReminders(
    _now: Date,
    notBefore: Date,
    notAfter: Date,
    limit: number,
  ): Promise<WatchdogAlertRecordDocument[]> {
    this.claims.push({ notBefore, notAfter, limit });
    return this.reminders.splice(0, limit);
  }
}
