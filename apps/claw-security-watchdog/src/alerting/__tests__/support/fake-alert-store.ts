import { randomUUID } from 'node:crypto';
import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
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
      status: 'pending',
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

  async markDigestSent(digestBatchId: string): Promise<void> {
    for (const record of this.records.values()) {
      if (record.digestBatchId === digestBatchId && record.status === 'digesting') {
        this.records.set(record._id, { ...record, status: 'digested' });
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
