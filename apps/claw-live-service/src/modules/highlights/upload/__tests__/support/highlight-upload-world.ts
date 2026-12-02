// An in-memory upload repository and a temp volume, for the upload specs. The real services, the
// real file adapter and the real controller run on top of them; only the database, ffprobe, the
// policy and the entitlements are fakes.

import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type HighlightUpload, HighlightUploadStatus } from '../../../../../generated/prisma';
import type {
  HighlightNewUpload,
  HighlightUploadFacts,
  HighlightUploadJob,
} from '../../types/highlight-upload.types';
import { highlightUploadEmptyBitmap } from '../../utilities/highlight-upload-rules.utility';

const OPEN = [
  HighlightUploadStatus.UPLOADING,
  HighlightUploadStatus.VALIDATING,
  HighlightUploadStatus.READY,
] as const;

export class FakeUploadRepository {
  readonly rows = new Map<string, HighlightUpload>();
  /** upload id -> the job that reads it. */
  readonly jobs = new Map<string, HighlightUploadJob & { id: string }>();

  create(input: HighlightNewUpload): Promise<HighlightUpload> {
    const now = new Date();
    const row: HighlightUpload = {
      id: `up${randomBytes(8).toString('hex')}`,
      ...input,
      status: HighlightUploadStatus.UPLOADING,
      received: highlightUploadEmptyBitmap(input.totalChunks),
      failureCode: null,
      durationMs: null,
      width: null,
      height: null,
      sha256: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(row.id, row);
    return Promise.resolve({ ...row });
  }

  findOwned(userId: string, id: string): Promise<HighlightUpload | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row?.userId === userId ? { ...row } : null);
  }

  findById(id: string): Promise<HighlightUpload | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row === undefined ? null : { ...row });
  }

  openOfUser(userId: string): Promise<HighlightUpload[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.userId === userId && OPEN.includes(row.status as never))
        .map((row) => ({ ...row })),
    );
  }

  openBytes(): Promise<bigint> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => OPEN.includes(row.status as never))
        .reduce((total, row) => total + row.sizeBytes, 0n),
    );
  }

  countSince(userId: string, since: Date): Promise<number> {
    return Promise.resolve(
      [...this.rows.values()].filter((row) => row.userId === userId && row.createdAt >= since)
        .length,
    );
  }

  markReceived(userId: string, id: string, index: number): Promise<Uint8Array | null> {
    const row = this.rows.get(id);
    if (row?.userId !== userId || row.status !== HighlightUploadStatus.UPLOADING) {
      return Promise.resolve(null);
    }
    const next = new Uint8Array(row.received);
    next[index >> 3] = (next[index >> 3] ?? 0) | (1 << (index & 7));
    row.received = next;
    row.updatedAt = new Date();
    return Promise.resolve(next);
  }

  transition(
    id: string,
    from: readonly HighlightUploadStatus[],
    to: HighlightUploadStatus,
    data: Partial<Pick<HighlightUpload, 'failureCode'>> = {},
  ): Promise<boolean> {
    const row = this.rows.get(id);
    if (row === undefined || !from.includes(row.status)) return Promise.resolve(false);
    Object.assign(row, data, { status: to, updatedAt: new Date() });
    return Promise.resolve(true);
  }

  markReady(id: string, facts: HighlightUploadFacts): Promise<boolean> {
    const row = this.rows.get(id);
    if (row?.status !== HighlightUploadStatus.VALIDATING) return Promise.resolve(false);
    Object.assign(row, facts, { status: HighlightUploadStatus.READY, updatedAt: new Date() });
    return Promise.resolve(true);
  }

  idleSince(
    statuses: readonly HighlightUploadStatus[],
    cutoff: Date,
    take: number,
  ): Promise<HighlightUpload[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => statuses.includes(row.status) && row.updatedAt < cutoff)
        .slice(0, take)
        .map((row) => ({ ...row })),
    );
  }

  readyRows(take: number): Promise<HighlightUpload[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.status === HighlightUploadStatus.READY)
        .slice(0, take)
        .map((row) => ({ ...row })),
    );
  }

  jobOf(uploadId: string): Promise<HighlightUploadJob | null> {
    return Promise.resolve(this.jobs.get(uploadId) ?? null);
  }

  uploadIdOfJob(jobId: string): Promise<string | null> {
    const found = [...this.jobs.entries()].find(([, job]) => job.id === jobId);
    return Promise.resolve(found?.[0] ?? null);
  }

  idsOfUser(userId: string): Promise<Array<{ id: string }>> {
    return Promise.resolve(
      [...this.rows.values()].filter((row) => row.userId === userId).map(({ id }) => ({ id })),
    );
  }

  deleteRow(id: string): Promise<void> {
    this.rows.delete(id);
    return Promise.resolve();
  }

  deleteUserRows(userId: string): Promise<number> {
    let count = 0;
    for (const row of [...this.rows.values()]) {
      if (row.userId === userId && this.rows.delete(row.id)) count += 1;
    }
    return Promise.resolve(count);
  }

  deleteRowsOlderThan(cutoff: Date): Promise<number> {
    let count = 0;
    for (const row of [...this.rows.values()]) {
      const ended = !OPEN.includes(row.status as never);
      if (ended && row.updatedAt < cutoff && this.rows.delete(row.id)) count += 1;
    }
    return Promise.resolve(count);
  }

  existing(ids: readonly string[]): Promise<Set<string>> {
    return Promise.resolve(new Set(ids.filter((id) => this.rows.has(id))));
  }
}

export async function createUploadRoot(): Promise<{ root: string; remove: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), 'highlight-upload-'));
  return { root, remove: () => rm(root, { recursive: true, force: true }) };
}
