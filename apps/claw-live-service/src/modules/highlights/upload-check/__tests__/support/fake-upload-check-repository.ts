// The worker's check repository over the in-memory upload rows of the upload specs, with the same rules as the SQL:
// claim the oldest queued row with a free lease and a due retry time, bump the generation and the attempts, and
// make every write name the claim's generation and owner and need the row to still be VALIDATING.

import { type HighlightUpload, HighlightUploadStatus } from '../../../../../generated/prisma';
import type {
  HighlightUploadClaim,
  HighlightUploadPassed,
} from '../../types/highlight-upload-check.types';

export class FakeUploadCheckRepository {
  /** What every write of the isolated worker did, in order. */
  readonly writes: string[] = [];

  constructor(private readonly rows: Map<string, HighlightUpload>) {}

  claimNext(owner: string, leaseMs: number): Promise<HighlightUploadClaim | null> {
    const now = Date.now();
    const next = [...this.rows.values()]
      .filter(
        (row) =>
          row.status === HighlightUploadStatus.VALIDATING &&
          row.checkQueuedAt !== null &&
          row.checkMaxSeconds !== null &&
          row.checkMaxHeight !== null &&
          row.checkMaxBytes !== null &&
          (row.checkLeaseExpiresAt === null || row.checkLeaseExpiresAt.getTime() < now) &&
          (row.checkRetryAt === null || row.checkRetryAt.getTime() <= now),
      )
      .sort((a, b) => (a.checkQueuedAt?.getTime() ?? 0) - (b.checkQueuedAt?.getTime() ?? 0))[0];
    if (next === undefined) return Promise.resolve(null);
    next.checkLeaseOwner = owner;
    next.checkLeaseExpiresAt = new Date(now + leaseMs);
    next.checkGeneration += 1;
    next.checkAttempts += 1;
    next.checkRetryAt = null;
    next.updatedAt = new Date();
    this.writes.push(`claim:${next.id}`);
    return Promise.resolve({
      id: next.id,
      sizeBytes: next.sizeBytes,
      maxSeconds: next.checkMaxSeconds ?? 0,
      maxHeight: next.checkMaxHeight ?? 0,
      maxBytes: next.checkMaxBytes ?? 0n,
      generation: next.checkGeneration,
      attempts: next.checkAttempts,
      queuedAt: next.checkQueuedAt ?? new Date(),
    });
  }

  private owned(claim: HighlightUploadClaim, owner: string): HighlightUpload | null {
    const row = this.rows.get(claim.id);
    return row?.status === HighlightUploadStatus.VALIDATING &&
      row.checkGeneration === claim.generation &&
      row.checkLeaseOwner === owner
      ? row
      : null;
  }

  renew(claim: HighlightUploadClaim, owner: string, leaseMs: number): Promise<boolean> {
    const row = this.owned(claim, owner);
    if (row === null) return Promise.resolve(false);
    row.checkLeaseExpiresAt = new Date(Date.now() + leaseMs);
    return Promise.resolve(true);
  }

  pass(claim: HighlightUploadClaim, owner: string, facts: HighlightUploadPassed): Promise<boolean> {
    const row = this.owned(claim, owner);
    if (row === null) return Promise.resolve(false);
    Object.assign(row, facts, {
      status: HighlightUploadStatus.READY,
      scannedAt: new Date(),
      checkLeaseOwner: null,
      checkLeaseExpiresAt: null,
      updatedAt: new Date(),
    });
    this.writes.push(`pass:${claim.id}`);
    return Promise.resolve(true);
  }

  refuse(claim: HighlightUploadClaim, owner: string, code: string): Promise<boolean> {
    const row = this.owned(claim, owner);
    if (row === null) return Promise.resolve(false);
    Object.assign(row, {
      status: HighlightUploadStatus.REJECTED,
      failureCode: code,
      checkLeaseOwner: null,
      checkLeaseExpiresAt: null,
      updatedAt: new Date(),
    });
    this.writes.push(`refuse:${claim.id}:${code}`);
    return Promise.resolve(true);
  }

  retryLater(claim: HighlightUploadClaim, owner: string, delayMs: number): Promise<boolean> {
    const row = this.owned(claim, owner);
    if (row === null) return Promise.resolve(false);
    Object.assign(row, {
      checkLeaseOwner: null,
      checkLeaseExpiresAt: null,
      checkRetryAt: new Date(Date.now() + delayMs),
      updatedAt: new Date(),
    });
    this.writes.push(`retry:${claim.id}:${String(delayMs)}`);
    return Promise.resolve(true);
  }
}
