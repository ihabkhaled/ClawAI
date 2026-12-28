import { randomUUID } from 'node:crypto';
import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
  WatchdogEventAlertOutcome,
} from '../../types/alerting.types';
import type { WatchdogAlertStorePort } from '../../types/ports.types';

/**
 * In-memory fake of `WatchdogAlertStore`, mirroring its unique-findingId dedupe guarantee and
 * its atomic "claim" semantics — enough to prove dedupe, digest batching and ack behavior
 * without touching Mongo. Same approach `src/retention/__tests__/retention-job.test.ts` uses
 * for its repository fake.
 */
export class FakeAlertStore implements WatchdogAlertStorePort {
  readonly records = new Map<string, WatchdogAlertRecordDocument>();
  private readonly findingIdIndex = new Set<string>();

  async ensureIndexes(): Promise<void> {
    await Promise.resolve();
  }

  async createIfNew(input: WatchdogAlertRecordInput): Promise<WatchdogAlertRecordDocument | null> {
    if (this.findingIdIndex.has(input.findingId)) {
      return null;
    }
    this.findingIdIndex.add(input.findingId);
    const document: WatchdogAlertRecordDocument = {
      ...input,
      _id: randomUUID(),
      status: input.ownWorkActor === undefined ? 'pending' : 'stored',
      emailSentAt: null,
      digestBatchId: null,
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      createdAt: new Date(),
    };
    this.records.set(document._id, document);
    return document;
  }

  async recordEventOccurrence(
    input: WatchdogAlertRecordInput,
  ): Promise<WatchdogEventAlertOutcome | null> {
    const existing = [...this.records.values()].find(
      (record) => record.dedupeKey !== undefined && record.dedupeKey === input.dedupeKey,
    );
    if (existing === undefined) {
      const created = await this.createIfNew(input);
      return created === null ? null : { document: created, created: true, reopened: false };
    }
    const seenAt = input.lastSeenAt?.getTime() ?? 0;
    const lastAt = existing.lastSeenAt?.getTime() ?? 0;
    const newer =
      seenAt > lastAt ||
      (seenAt === lastAt && (input.lastEventId ?? '') > (existing.lastEventId ?? ''));
    if (!newer) {
      return null;
    }
    const reopened = existing.acknowledged;
    const updated: WatchdogAlertRecordDocument = {
      ...existing,
      ...(reopened
        ? {
            status: input.ownWorkActor === undefined ? ('pending' as const) : ('stored' as const),
            emailSentAt: null,
            digestBatchId: null,
          }
        : {}),
      occurrenceCount: (existing.occurrenceCount ?? 1) + 1,
      ...(input.lastSeenAt === undefined ? {} : { lastSeenAt: input.lastSeenAt }),
      ...(input.lastEventId === undefined ? {} : { lastEventId: input.lastEventId }),
      acknowledged: false,
      resolvedReason: null,
    };
    this.records.set(existing._id, updated);
    return { document: updated, created: false, reopened };
  }

  async claimForImmediateEmail(id: string): Promise<WatchdogAlertRecordDocument | null> {
    const record = this.records.get(id);
    if (record?.status !== 'pending') {
      return null;
    }
    const updated: WatchdogAlertRecordDocument = {
      ...record,
      status: 'emailed',
      emailSentAt: new Date(),
    };
    this.records.set(id, updated);
    return updated;
  }

  async claimLowSeverityDigestBatch(
    digestBatchId: string,
    maxBatchSize = 200,
  ): Promise<WatchdogAlertRecordDocument[]> {
    const pending = [...this.records.values()]
      .filter((record) => record.status === 'pending' && record.severity === 'low')
      .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
      .slice(0, maxBatchSize);
    const claimed: WatchdogAlertRecordDocument[] = [];
    for (const record of pending) {
      const updated: WatchdogAlertRecordDocument = {
        ...record,
        status: 'digesting',
        digestBatchId,
      };
      this.records.set(record._id, updated);
      claimed.push(updated);
    }
    return claimed;
  }

  async resolveStaleMonitoringGaps(olderThan: Date): Promise<number> {
    let count = 0;
    for (const record of this.records.values()) {
      if (
        record.category === 'monitoring-gap' &&
        !record.acknowledged &&
        (record.lastSeenAt?.getTime() ?? Number.POSITIVE_INFINITY) < olderThan.getTime()
      ) {
        this.records.set(record._id, {
          ...record,
          acknowledged: true,
          acknowledgedAt: new Date(),
          acknowledgedByUserId: 'system',
          resolvedReason: 'not-seen-for-6h',
        });
        count += 1;
      }
    }
    return count;
  }

  async markEmailOutcome(id: string, status: 'stored' | 'email-failed'): Promise<void> {
    const record = this.records.get(id);
    if (record?.status === 'emailed') {
      this.records.set(id, { ...record, status, emailSentAt: null });
    }
  }

  async listPendingHigh(limit: number): Promise<WatchdogAlertRecordDocument[]> {
    return [...this.records.values()]
      .filter(
        (record) =>
          record.status === 'pending' &&
          record.severity === 'high' &&
          !record.acknowledged &&
          record.emailHeld !== true,
      )
      .slice(0, limit);
  }

  async holdForSummary(id: string): Promise<void> {
    const record = this.records.get(id);
    if (record?.status === 'pending') {
      this.records.set(id, { ...record, emailHeld: true });
    }
  }

  async claimHeldBatch(batchId: string): Promise<WatchdogAlertRecordDocument[]> {
    const claimed: WatchdogAlertRecordDocument[] = [];
    for (const record of this.records.values()) {
      if (record.status === 'pending' && record.emailHeld === true && !record.acknowledged) {
        const updated = { ...record, status: 'digesting' as const, digestBatchId: batchId };
        this.records.set(record._id, updated);
        claimed.push(updated);
      }
    }
    return claimed;
  }

  async markSuppressed(id: string): Promise<void> {
    const record = this.records.get(id);
    if (record?.status === 'pending') {
      this.records.set(id, { ...record, status: 'stored', suppressed: true });
    }
  }

  async releaseSuppressed(id: string): Promise<void> {
    const record = this.records.get(id);
    if (record?.status === 'stored' && record.suppressed === true) {
      this.records.set(id, { ...record, status: 'pending', suppressed: false });
    }
  }

  async markDigestSent(digestBatchId: string, sent = true): Promise<void> {
    for (const record of this.records.values()) {
      if (record.digestBatchId === digestBatchId && record.status === 'digesting') {
        this.records.set(record._id, { ...record, status: sent ? 'digested' : 'stored' });
      }
    }
  }

  async listUnread(limit: number): Promise<WatchdogAlertRecordDocument[]> {
    return [...this.records.values()]
      .filter((record) => !record.acknowledged)
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, limit);
  }

  async acknowledge(id: string, userId: string): Promise<WatchdogAlertRecordDocument | null> {
    const record = this.records.get(id);
    if (record === undefined) {
      return null;
    }
    const updated: WatchdogAlertRecordDocument = {
      ...record,
      acknowledged: true,
      acknowledgedAt: new Date(),
      acknowledgedByUserId: userId,
    };
    this.records.set(id, updated);
    return updated;
  }
}
