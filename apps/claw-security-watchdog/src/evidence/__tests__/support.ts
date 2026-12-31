import type { EvidenceStorePort, AlertEvidenceDocument, EvidenceLimits } from '../evidence.types';

export const LIMITS: EvidenceLimits = {
  enabled: true,
  delaySeconds: 60,
  windowSeconds: 60,
  maxRows: 100,
  maxKilobytes: 64,
  maxPerHour: 20,
  timeoutSeconds: 5,
  maxAttempts: 3,
};

export const NOW = new Date('2026-12-29T10:00:00.000Z');

export class FakeEvidenceStore implements EvidenceStorePort {
  readonly documents = new Map<string, AlertEvidenceDocument>();

  async insert(document: AlertEvidenceDocument): Promise<void> {
    if (this.documents.has(document._id)) return;
    this.documents.set(document._id, structuredClone(document));
  }

  async replace(document: AlertEvidenceDocument): Promise<void> {
    this.documents.set(document._id, structuredClone(document));
  }

  async countSince(since: Date): Promise<number> {
    let total = 0;
    for (const document of this.documents.values()) {
      const times = document.takenAt ?? [document.createdAt];
      total += times.filter((at) => at.getTime() >= since.getTime()).length;
    }
    return total;
  }

  async claimDue(
    now: Date,
    staleBefore: Date,
    maxAttempts: number,
  ): Promise<AlertEvidenceDocument | null> {
    const due = [...this.documents.values()].find(
      (document) =>
        document.attempts < maxAttempts &&
        ((document.state === 'pending' && document.dueAt <= now) ||
          (document.state === 'collecting' &&
            document.claimedAt !== null &&
            document.claimedAt < staleBefore)),
    );
    if (due === undefined) return null;
    Object.assign(due, { state: 'collecting', claimedAt: now, attempts: due.attempts + 1 });
    return { ...due };
  }

  async abandonExhausted(staleBefore: Date, maxAttempts: number): Promise<void> {
    for (const document of this.documents.values()) {
      if (
        document.state === 'collecting' &&
        document.attempts >= maxAttempts &&
        document.claimedAt !== null &&
        document.claimedAt < staleBefore
      ) {
        Object.assign(document, { state: 'unavailable', reason: 'service-unreachable' });
      }
    }
  }

  async finish(id: string, claimedAt: Date, patch: Partial<AlertEvidenceDocument>): Promise<void> {
    const document = this.documents.get(id);
    if (document?.state !== 'collecting' || document.claimedAt?.getTime() !== claimedAt.getTime()) {
      return;
    }
    Object.assign(document, patch);
  }

  async find(id: string): Promise<AlertEvidenceDocument | null> {
    return this.documents.get(id) ?? null;
  }
}
