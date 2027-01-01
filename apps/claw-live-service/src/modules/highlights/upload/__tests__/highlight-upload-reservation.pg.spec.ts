// The per-user open-bytes cap and the untouched-upload expiry on REAL Postgres, from two connection pools
// (two replicas): only a real database proves the lock, and `bit_count` on the real bytea. Skipped unless
// HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that has the live-service migrations
// applied (never the app's own database).

import { openPgDatabase, type PgDatabase } from '../../__tests__/support/highlight-pg.helper';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { HighlightJobStatus, HighlightUploadStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_UPLOAD_POOL_FULL } from '../constants/highlight-upload.constants';
import { HighlightUploadRepository } from '../repositories/highlight-upload.repository';
import type { HighlightUploadRow } from '../types/highlight-upload.types';

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
const GIB = 1024n ** 3n;

const client = (): PgDatabase => openPgDatabase(OWNER_URL);

let clients: PgDatabase[] = [];
const replica = (index: number): HighlightUploadRepository =>
  new HighlightUploadRepository(clients[index % clients.length] as never);
const input = (userId: string, sizeBytes: bigint) => ({
  userId,
  extension: 'mp4',
  sizeBytes,
  chunkBytes: 4_194_304,
  totalChunks: 9,
});

/** A create with no pool ceiling answers a row or null, never the pool refusal. */
async function rowOf(
  index: number,
  upload: ReturnType<typeof input>,
  maxOpenBytes: bigint,
  replacedIds: readonly string[],
): Promise<HighlightUploadRow | null> {
  const made = await replica(index).createWithinUserLimit(upload, maxOpenBytes, replacedIds);
  return made === HIGHLIGHT_UPLOAD_POOL_FULL ? null : made;
}

describe.skipIf(OWNER_URL === '')('upload reservations on real Postgres', () => {
  beforeAll(() => {
    clients = [client(), client()];
  });

  afterAll(async () => {
    await (clients[0] as PgDatabase).orm.public.HighlightUpload.where((row) =>
      row.userId.like('qa-cap-%'),
    ).deleteAndCount();
    await Promise.all(clients.map((one) => one.close()));
  });

  it('lets 20 parallel creates of 1 GiB reserve exactly a 4 GiB cap, per user', async () => {
    const users = [`qa-cap-${randomUUID()}`, `qa-cap-${randomUUID()}`];
    const results = await Promise.all(
      users.map((userId) =>
        Promise.all(
          Array.from({ length: 20 }, (_unused, index) =>
            replica(index).createWithinUserLimit(input(userId, GIB), 4n * GIB, []),
          ),
        ),
      ),
    );

    for (const [index, userId] of users.entries()) {
      expect(results[index]?.filter((row) => row !== null)).toHaveLength(4);
      await expect(
        (clients[0] as PgDatabase).orm.public.HighlightUpload.where({ userId })
          .aggregate((agg) => ({ total: agg.count() }))
          .then((counted) => counted.total),
      ).resolves.toBe(4);
    }
  }, 60_000);

  it('lets 20 users at once fill a shared Free pool exactly, never past it', async () => {
    const owner = clients[0] as PgDatabase;
    await owner.orm.public.HighlightUpload.where((row) =>
      row.userId.like('qa-cap-%'),
    ).deleteAndCount();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_unused, index) =>
        replica(index).createWithinUserLimit(
          input(`qa-cap-${randomUUID()}`, GIB),
          2n * GIB,
          [],
          5n * GIB,
        ),
      ),
    );

    expect(results.filter((one) => one === HIGHLIGHT_UPLOAD_POOL_FULL)).toHaveLength(15);
    await expect(
      owner.orm.public.HighlightUpload.where((row) => row.userId.like('qa-cap-%'))
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).resolves.toBe(5);
    await owner.orm.public.HighlightUpload.where((row) =>
      row.userId.like('qa-cap-%'),
    ).deleteAndCount();
  }, 60_000);

  it('finds an upload still receiving by when it began, not by its last chunk', async () => {
    const userId = `qa-cap-${randomUUID()}`;
    await replica(0).createWithinUserLimit(input(userId, 10n), GIB, []);
    const [made] = await replica(0).openOfUser(userId);
    const ids = async (cutoff: Date): Promise<string[]> =>
      (await replica(1).uploadingStartedBefore(cutoff, 100)).map((row) => row.id);

    await expect(ids(new Date(Date.now() + 60_000))).resolves.toContain(made?.id);
    await expect(ids(new Date(Date.now() - 60_000))).resolves.not.toContain(made?.id);
  });

  it('does not count an ended upload', async () => {
    const userId = `qa-cap-${randomUUID()}`;
    const first = await rowOf(0, input(userId, GIB), GIB, []);
    await expect(replica(1).createWithinUserLimit(input(userId, 1n), GIB, [])).resolves.toBeNull();
    await replica(0).transition(
      first?.id ?? '',
      [HighlightUploadStatus.UPLOADING],
      HighlightUploadStatus.CANCELLED,
    );
    await expect(
      replica(1).createWithinUserLimit(input(userId, GIB), GIB, []),
    ).resolves.not.toBeNull();
  });

  it('finds and expires only an upload that never received a chunk', async () => {
    const userId = `qa-cap-${randomUUID()}`;
    const empty = await rowOf(0, input(userId, 10n), GIB, []);
    const started = await rowOf(0, input(userId, 10n), GIB, []);
    await replica(0).markReceived(userId, started?.id ?? '', 8);
    const later = new Date(Date.now() + 60_000);

    const found = await replica(1).untouchedSince(later, 1000);
    const ids = found.map((row) => row.id);
    expect(ids).toContain(empty?.id);
    expect(ids).not.toContain(started?.id);
    await expect(
      replica(1).untouchedSince(new Date(Date.now() - 3_600_000), 1000),
    ).resolves.not.toContainEqual(expect.objectContaining({ id: empty?.id }));

    const stale = found.find((row) => row.id === empty?.id);
    await replica(0).markReceived(userId, empty?.id ?? '', 0);
    await expect(
      replica(1).expireUntouched(empty?.id ?? '', stale?.received ?? new Uint8Array(), later),
    ).resolves.toBe(false);

    const other = await rowOf(0, input(userId, 10n), GIB, []);
    await expect(
      replica(1).expireUntouched(other?.id ?? '', other?.received ?? new Uint8Array(), later),
    ).resolves.toBe(true);
  });

  // ADR-270: the file stays until the job ends, so a job that already copied it must not use up the
  // user's room, while the kept file of a failed job still does.
  it('counts a kept file, but not the file a running job already copied', async () => {
    const owner = clients[0] as PgDatabase;
    const userId = `qa-cap-${randomUUID()}`;
    const upload = await rowOf(0, input(userId, GIB), GIB, []);
    const uploadId = upload?.id ?? '';
    const job = await owner.orm.public.HighlightJob.create({
      userId,
      planSlug: 'pro',
      status: HighlightJobStatus.RUNNING,
      idempotencyKey: randomUUID(),
      requestHash: 'hash',
      sourceUrl: `upload:${uploadId}`,
      sourceIdentity: 'a'.repeat(64),
      platform: 'DISCORD',
      watchUrl: `upload:${uploadId}`,
      sourceKind: 'UPLOAD',
      sourceUploadId: uploadId,
      durationMs: 60_000,
      outputLanguage: 'en',
      aspect: 'PORTRAIT',
      clipCount: 1,
      clipMinMs: 10_000,
      clipMaxMs: 30_000,
      policyVersion: 1,
      estimateLowMicroUsd: 0n,
      estimateHighMicroUsd: 0n,
      approvedMaxMicroUsd: 0n,
    });
    const another = () => replica(1).createWithinUserLimit(input(userId, GIB), GIB, []);

    // Not copied yet: the file is still the only copy and counts.
    await expect(another()).resolves.toBeNull();

    const finishedAt = new Date();
    await owner.orm.public.HighlightJob.where({ id: job.id }).updateFirst({
      status: HighlightJobStatus.FAILED,
      finishedAt,
    });
    await owner.orm.public.HighlightAsset.create({
      jobId: job.id,
      kind: 'SOURCE',
      relativePath: `qa/${job.id}`,
      sha256: 'a',
    });
    await expect(another()).resolves.toBeNull();
    await expect(replica(0).jobOf(uploadId)).resolves.toEqual({
      isEnded: true,
      isDeleting: false,
      isRetryable: true,
      finishedAt,
    });

    await owner.orm.public.HighlightJob.where({ id: job.id }).updateFirst({
      status: HighlightJobStatus.RUNNING,
      finishedAt: null,
    });
    await expect(another()).resolves.not.toBeNull();
    await owner.orm.public.HighlightJob.where({ id: job.id }).deleteFirst();
  });

  it('pages through the checked uploads by id', async () => {
    const userId = `qa-cap-${randomUUID()}`;
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const row = await rowOf(0, input(userId, 10n), GIB, []);
      ids.push(row?.id ?? '');
    }
    await (clients[0] as PgDatabase).orm.public.HighlightUpload.where({
      userId,
    }).updateAndCount({ status: HighlightUploadStatus.READY });
    const seen: string[] = [];
    let page = await replica(1).readyRows(2);
    while (page.length > 0) {
      seen.push(...page.map((row) => row.id));
      page = await replica(1).readyRows(2, seen.at(-1));
    }
    expect(seen).toEqual(expect.arrayContaining(ids));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('does not count the uploads a create replaces', async () => {
    const userId = `qa-cap-${randomUUID()}`;
    const first = await rowOf(0, input(userId, GIB), GIB, []);
    await expect(
      replica(1).createWithinUserLimit(input(userId, GIB), GIB, [first?.id ?? '']),
    ).resolves.not.toBeNull();
  });

  it('does not expire an untouched upload that was refreshed after the sweeper chose it', async () => {
    const userId = `qa-cap-${randomUUID()}`;
    const made = await rowOf(0, input(userId, 10n), GIB, []);
    const id = made?.id ?? '';
    const received = made?.received ?? new Uint8Array();
    const cutoff = new Date(Date.now() + 200);
    expect((await replica(1).untouchedSince(cutoff, 1000)).map((row) => row.id)).toContain(id);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await expect(replica(0).touchUntouched('someone-else', id)).resolves.toBe(false);
    await expect(replica(0).touchUntouched(userId, id)).resolves.toBe(true);
    await expect(replica(1).expireUntouched(id, received, cutoff)).resolves.toBe(false);
  });
});
