import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { seedAsset, seedJob } from '../../../__tests__/support/highlight-rows';
import { HighlightUploadRepository } from '../highlight-upload.repository';

describe.skipIf(!specDatabaseUrl)('HighlightUploadRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightUploadRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightUploadRepository(prisma);
  });

  afterAll(async () => close());

  const input = (userId: string, sizeBytes = 10n) => ({
    userId,
    extension: 'mp4',
    sizeBytes,
    chunkBytes: 5,
    totalChunks: 2,
  });
  const create = async (
    userId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<string> => {
    const row = await prisma.orm.public.HighlightUpload.create({
      ...input(userId),
      received: new Uint8Array([0]),
      ...overrides,
    });
    return row.id;
  };
  const read = (id: string) => repository.findById(id);
  const old = new Date('1970-01-02T00:00:00Z');
  const cutoff = new Date('1971-01-01T00:00:00Z');
  const newUser = (): string => `user-${randomUUID()}`;

  it('keeps a user inside the open-bytes cap, not counting replaced or copied uploads', async () => {
    const userId = newUser();
    const first = await repository.createWithinUserLimit(input(userId), 20n, []);
    expect(first).toMatchObject({ userId, sizeBytes: 10n, status: 'UPLOADING' });
    const id = (first as { id: string }).id;
    expect(await repository.createWithinUserLimit(input(userId, 11n), 20n, [])).toBeNull();
    expect(await repository.createWithinUserLimit(input(userId, 11n), 20n, [id])).not.toBeNull();

    const owner = newUser();
    const copied = await create(owner);
    const jobId = await seedJob(prisma, {
      userId: owner,
      status: 'RUNNING',
      sourceKind: 'UPLOAD',
      sourceUploadId: copied,
    });
    await seedAsset(prisma, jobId, 'SOURCE');
    expect(await repository.createWithinUserLimit(input(owner), 10n, [])).not.toBeNull();
  });

  it('refuses a full shared pool and writes nothing', async () => {
    const userId = newUser();

    expect(await repository.createWithinUserLimit(input(userId), 100n, [], 5n)).toBe('POOL_FULL');
    expect(await repository.idsOfUser(userId)).toEqual([]);
    const made = await repository.createWithinUserLimit(input(userId), 100n, [], 10n ** 15n);
    expect(made).toMatchObject({ userId });
    expect(await repository.openBytes()).toBeGreaterThanOrEqual(10n);
  });

  it('answers only the owner and sets one bit per chunk, even in parallel', async () => {
    const userId = newUser();
    const id = await create(userId);

    expect((await repository.findOwned(userId, id))?.id).toBe(id);
    expect(await repository.findOwned('other', id)).toBeNull();
    expect((await repository.openOfUser(userId)).map((row) => row.id)).toEqual([id]);
    expect(await repository.countSince(userId, new Date(0))).toBe(1);
    expect(await repository.markReceived('other', id, 0)).toBeNull();
    await Promise.all([0, 1].map((index) => repository.markReceived(userId, id, index)));
    expect((await read(id))?.received).toEqual(new Uint8Array([0b11]));
    expect(await repository.touchUntouched(userId, id)).toBe(true);
    expect(await repository.touchUntouched('other', id)).toBe(false);
  });

  it('expires only an upload that is still idle and empty', async () => {
    const userId = newUser();
    const idle = await create(userId, { updatedAt: old, createdAt: old });
    const sent = await create(userId, { updatedAt: old, received: new Uint8Array([1]) });

    const untouched = await repository.untouchedSince(cutoff, 100);
    const found = untouched.find((row) => row.id === idle)!;
    expect(untouched.map((row) => row.id)).not.toContain(sent);
    expect((await repository.uploadingStartedBefore(cutoff, 100)).map((r) => r.id)).toContain(idle);
    expect((await repository.idleSince(['UPLOADING'], cutoff, 100)).map((r) => r.id)).toContain(
      sent,
    );
    expect(await repository.expireUntouched(idle, new Uint8Array([1]), cutoff)).toBe(false);
    expect(await repository.expireUntouched(idle, found.received, cutoff)).toBe(true);
    expect((await read(idle))?.status).toBe('EXPIRED');
    expect(await repository.markReceived(userId, idle, 0)).toBeNull();
  });

  it('moves through the check states and finds stale, live and refused checks', async () => {
    const id = await create(newUser());
    const limits = { maxSeconds: 60, maxHeight: 720, maxBytes: 99n };

    expect(await repository.queueCheck(id, limits as never)).toBe(true);
    expect(await repository.queueCheck(id, limits as never)).toBe(false);
    expect(await read(id)).toMatchObject({ status: 'VALIDATING', checkMaxBytes: 99n });
    const later = new Date(Date.now() + 60_000);
    expect((await repository.staleChecks(later, 1000)).map((row) => row.id)).toContain(id);
    await prisma.orm.public.HighlightUpload.where({ id }).updateAndCount({
      checkLeaseExpiresAt: new Date('2999-01-01'),
    });
    expect(await repository.hasLiveCheck(new Date())).toBe(true);
    expect(await repository.transition(id, ['READY'], 'EXPIRED')).toBe(false);
    expect(
      await repository.transition(id, ['VALIDATING'], 'REJECTED', { failureCode: 'BAD' }),
    ).toBe(true);
    expect((await read(id))?.failureCode).toBe('BAD');
    const refused = await repository.recentlyRefused(new Date(Date.now() - 60_000), 1000);
    expect(refused.map((row) => row.id)).toContain(id);
  });

  it('pages ready uploads by id and tells what its job is doing', async () => {
    const userId = newUser();
    const ready = [
      await create(userId, { status: 'READY' }),
      await create(userId, { status: 'READY' }),
    ].sort();
    expect((await repository.readyRows(1000)).map((row) => row.id)).toEqual(
      expect.arrayContaining(ready),
    );
    expect((await repository.readyRows(1000, ready[0])).map((row) => row.id)).not.toContain(
      ready[0],
    );

    const uploadId = ready[0]!;
    expect(await repository.jobOf(uploadId)).toBeNull();
    const jobId = await seedJob(prisma, {
      status: 'FAILED',
      sourceKind: 'UPLOAD',
      sourceUploadId: uploadId,
      finishedAt: old,
    });
    expect(await repository.jobOf(uploadId)).toMatchObject({
      isEnded: true,
      isDeleting: false,
      finishedAt: old,
    });
    expect(await repository.uploadIdOfJob(jobId)).toBe(uploadId);
    expect(await repository.uploadIdOfJob('missing')).toBeNull();
  });

  it('deletes rows by id, by user and by age, keeping open ones', async () => {
    const userId = newUser();
    const open = await create(userId, { updatedAt: old });
    const done = await create(userId, { updatedAt: old, status: 'EXPIRED' });
    const extra = await create(userId);

    expect(await repository.existing([open, done, 'missing'])).toEqual(new Set([open, done]));
    expect(await repository.deleteRowsOlderThan(cutoff)).toBeGreaterThanOrEqual(1);
    expect(await read(done)).toBeNull();
    await repository.deleteRow(extra);
    expect(await repository.idsOfUser(userId)).toEqual([{ id: open }]);
    expect(await repository.deleteUserRows(userId)).toBe(1);
  });
});
