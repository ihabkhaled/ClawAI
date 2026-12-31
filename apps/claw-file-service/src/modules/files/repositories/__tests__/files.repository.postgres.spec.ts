import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FileIngestionStatus } from '../../../../generated/prisma';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { REMOVAL_REQUESTED_EXPIRY } from '../../constants/file-removal.constants';
import { AUDIO_PLACEHOLDER_PREFIX } from '../../constants/transcription.constants';
import { VIDEO_PLACEHOLDER_PREFIX } from '../../constants/video-processing.constants';
import type { CreateFileData, FileRow } from '../../types/files.types';
import { FilesRepository } from '../files.repository';

// Table-wide sweeps are asked about dates no other spec file uses, so only this file's rows answer.
const LONG_AGO = new Date('1990-01-01T00:00:00Z');
const CUTOFF = new Date('1990-06-01T00:00:00Z');

describe.skipIf(!specDatabaseUrl)('FilesRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: FilesRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new FilesRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const data = (userId: string, extra: Partial<CreateFileData> = {}): CreateFileData => ({
    userId,
    filename: 'a.txt',
    mimeType: 'text/plain',
    sizeBytes: 3,
    storagePath: '/x/a',
    ...extra,
  });
  const make = async (
    userId: string = randomUUID(),
    extra: Partial<CreateFileData> = {},
  ): Promise<FileRow> => {
    const row = await repository.create(data(userId, extra));
    if (row === null) throw new Error('not created');
    return row;
  };
  const video = (userId?: string): Promise<FileRow> =>
    make(userId, {
      mimeType: 'video/mp4',
      ingestionStatus: 'COMPLETED',
      extractedText: `${VIDEO_PLACEHOLDER_PREFIX} clip]`,
    });
  const age = (id: string, patch: { createdAt?: Date; updatedAt?: Date }): PromiseLike<number> =>
    prisma.orm.public.File.where({ id }).updateAndCount(patch);
  const read = async (id: string): Promise<FileRow> => {
    const row = await repository.findRowById(id);
    if (row === null) throw new Error(`no file ${id}`);
    return row;
  };
  const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

  it('stores a row without returning its bytes and reads each shape of it', async () => {
    const row = await make(randomUUID(), { content: 'QUJD', extractedText: 'ABC' });
    expect(row).not.toHaveProperty('content');
    await prisma.orm.public.FileChunk.createAndCount([
      { fileId: row.id, chunkIndex: 1, content: 'b' },
      { fileId: row.id, chunkIndex: 0, content: 'a' },
    ]);

    const full = await repository.findById(row.id);
    expect(full?.chunks.map((chunk) => chunk.content)).toEqual(['a', 'b']);
    const meta = await repository.findById(row.id, { metadataOnly: true });
    expect(meta).not.toHaveProperty('content');
    expect(meta).not.toHaveProperty('extractedText');
    expect(await repository.hasStoredContent(row.id)).toBe(true);
    expect(await repository.findStoredContent(row.id)).toBe('QUJD');
    const bare = await make();
    expect(await repository.hasStoredContent(bare.id)).toBe(false);
    expect(await repository.findStoredContent('missing')).toBeNull();
    expect(await repository.findExtractedText(row.id)).toBe('ABC');
    expect(await repository.findExtractedText('missing')).toBeNull();
    expect(await repository.findById('missing')).toBeNull();
  });

  it('lists an owner library files with the status the owner sees', async () => {
    const userId = randomUUID();
    const processing = await video(userId);
    const failed = await video(userId);
    await prisma.orm.public.File.where({ id: failed.id }).updateAndCount({ extractionError: 'x' });
    const audio = await make(userId, {
      mimeType: 'audio/mpeg',
      ingestionStatus: 'COMPLETED',
      extractedText: `${AUDIO_PLACEHOLDER_PREFIX} song]`,
    });
    await age(audio.id, { updatedAt: LONG_AGO });
    const noText = await make(userId, {
      ingestionStatus: 'COMPLETED',
      filename: 'Report_100%.pdf',
    });
    const pending = await make(userId, { filename: 'Report 1000.pdf' });
    await make(userId, { purpose: 'IMAGE_MASK' as never });
    await make();
    const listed = async (ingestionStatus: FileIngestionStatus): Promise<string[]> =>
      ids(await repository.findAll({ userId, ingestionStatus }, 1, 20)).sort();

    expect(await listed('PROCESSING')).toEqual([processing.id]);
    expect(await listed('FAILED')).toEqual([failed.id]);
    expect(await listed('COMPLETED')).toEqual([audio.id, noText.id].sort());
    expect(await listed('PENDING')).toEqual([pending.id]);
    expect(await repository.countAll({ userId })).toBe(5);
    expect(ids(await repository.findAll({ userId, search: 'report_100%' }, 1, 20))).toEqual([
      noText.id,
    ]);
    expect(await repository.countAll({ userId, search: '' })).toBe(5);
    expect(await repository.findAll({ userId }, 3, 2)).toHaveLength(1);
    expect(await repository.findPlaceholderIds([processing.id, noText.id])).toEqual(
      new Set([processing.id]),
    );
    expect(await repository.findPlaceholderIds([])).toEqual(new Set());
  });

  it('writes the ingestion outcome and fails only an unfinished row', async () => {
    const { id } = await make();
    await repository.updateIngestionStatus(id, 'PROCESSING');
    expect((await read(id)).ingestionStatus).toBe('PROCESSING');
    expect(await repository.failIfUnfinished(id, 'died')).toBe(true);
    expect(await repository.failIfUnfinished(id, 'again')).toBe(false);
    expect(await read(id)).toMatchObject({ ingestionStatus: 'FAILED', extractionError: 'died' });
    await repository.saveExtractionResult(id, {
      extractedText: 't',
      extractionError: null,
      status: 'COMPLETED',
    });
    expect(await repository.findExtractionState(id)).toEqual({
      mimeType: 'text/plain',
      extractedText: 't',
      extractionError: null,
      ingestionStatus: 'COMPLETED',
    });
    await expect(repository.updateIngestionStatus('missing', 'FAILED')).rejects.toThrow('File');
    await expect(
      repository.saveExtractionResult('missing', {
        extractedText: null,
        extractionError: null,
        status: 'FAILED',
      }),
    ).rejects.toThrow('File');
  });

  it('ends a video job only while the row still waits for it', async () => {
    const { id } = await video();
    await age(id, { updatedAt: LONG_AGO });
    expect(ids(await repository.findStaleVideoPlaceholders(CUTOFF, 10))).toEqual([id]);
    expect(await repository.touchVideoPlaceholder(id)).toBe(true);
    expect(await repository.findStaleVideoPlaceholders(CUTOFF, 10)).toEqual([]);
    const write = {
      extractedText: 'doc',
      extractionError: null,
      status: 'COMPLETED',
      metadata: { media: { seconds: 2 } },
    } as never;

    expect(await repository.saveVideoExtractionResult(id, write)).toBe(true);
    expect(await repository.saveVideoExtractionResult(id, write)).toBe(false);
    expect(await repository.touchVideoPlaceholder(id)).toBe(false);
    expect(await read(id)).toMatchObject({
      extractedText: 'doc',
      extractionMetadata: { media: { seconds: 2 } },
    });
  });

  it('settles old processing, pending and archive rows', async () => {
    const userId = randomUUID();
    const zip = await make(userId, { mimeType: 'application/zip' });
    const expiredZip = await make(userId, {
      mimeType: 'application/zip',
      retentionExpiresAt: LONG_AGO,
    });
    const text = await make(userId);
    for (const row of [zip, expiredZip, text]) {
      await age(row.id, { createdAt: LONG_AGO });
    }
    expect(ids(await repository.findPendingArchives(CUTOFF, [], 10))).toEqual([zip.id]);
    expect(await repository.findPendingArchives(CUTOFF, [zip.id], 10)).toEqual([]);
    expect(await repository.settleStalePending(CUTOFF, 10, 'never opened')).toEqual({
      failed: 2,
      completed: 1,
    });
    expect(await read(zip.id)).toMatchObject({
      ingestionStatus: 'FAILED',
      extractionError: 'never opened',
    });
    expect((await read(text.id)).ingestionStatus).toBe('COMPLETED');
    expect(await repository.settleStalePending(CUTOFF, 10, 'x')).toEqual({
      failed: 0,
      completed: 0,
    });

    await repository.updateIngestionStatus(text.id, 'PROCESSING');
    await age(text.id, { updatedAt: LONG_AGO });
    expect(ids(await repository.findStaleProcessingBefore(CUTOFF, 10))).toEqual([text.id]);
  });

  it('finds expired rows, marks one for removal and deletes it once', async () => {
    const row = await make(randomUUID(), { retentionExpiresAt: LONG_AGO });
    expect(ids(await repository.findExpiredBefore(CUTOFF, 10))).toContain(row.id);
    expect(await repository.isLiveRow(row.id)).toBe(false);
    const live = await make();
    expect(await repository.isLiveRow(live.id)).toBe(true);
    await repository.markForRemoval(live.id);
    expect((await read(live.id)).retentionExpiresAt).toEqual(REMOVAL_REQUESTED_EXPIRY);
    expect(await repository.isLiveRow(live.id)).toBe(false);
    expect(await repository.deleteIfPresent(live.id)).toBe(true);
    expect(await repository.deleteIfPresent(live.id)).toBe(false);
  });

  it('keeps an archive and its entries, only while the archive is live', async () => {
    const userId = randomUUID();
    const parent = await make(userId, { mimeType: 'application/zip', extractedText: 'manifest' });
    const child = async (path: string): Promise<FileRow | null> =>
      repository.createExtractedChild(data(userId, { filename: path }), parent.id, path);
    const second = await child('b.txt');
    const first = await child('a.txt');

    expect(first).toMatchObject({ isExtracted: true, parentFileId: parent.id });
    expect(await repository.createExtractedChild(data(randomUUID()), parent.id, 'z')).toBeNull();
    const order = [first?.id, second?.id];
    expect(ids(await repository.findArchiveChildren(parent.id, 10))).toEqual(order);
    expect(ids(await repository.findArchiveChildFiles(parent.id, userId, 10))).toEqual(order);
    expect(ids(await repository.findExtractedChildPaths(parent.id, userId))).toEqual(
      [...order].reverse(),
    );
    expect(await repository.findChildrenForRemoval(parent.id, userId)).toHaveLength(2);
    expect(await repository.findChildrenForRemoval(parent.id, randomUUID())).toEqual([]);
    expect(await repository.countArchiveChildren(parent.id)).toBe(2);
    expect(await repository.countChildrenByParent([parent.id, 'none'])).toEqual(
      new Map([[parent.id, 2]]),
    );
    expect(await repository.countChildrenByParent([])).toEqual(new Map());
    expect(await repository.findAll({ userId, parentFileId: parent.id }, 1, 10)).toHaveLength(2);

    await repository.recordExtractionMetadata(parent.id, {
      childFileCount: 2,
      totalExtractedBytes: 6,
    } as never);
    expect(await repository.findArchiveState(parent.id)).toMatchObject({
      userId,
      extractionMetadata: { childFileCount: 2 },
    });
    expect((await repository.findForUnlockRetry(parent.id))?.storagePath).toBe('/x/a');
    expect((await repository.findArchiveParent(parent.id))?.extractedText).toBe('manifest');
    await expect(repository.recordExtractionMetadata('missing', {} as never)).rejects.toThrow(
      'File',
    );
    await repository.markForRemoval(parent.id);
    expect(await child('late.txt')).toBeNull();
  });

  it('walks owners and one account files in id order, each owner once', async () => {
    const prefix = `zz-${randomUUID()}`;
    const rows = [await make(`${prefix}-b`), await make(`${prefix}-a`), await make(`${prefix}-a`)];
    const mine = rows
      .slice(1)
      .map((row) => row.id)
      .sort();

    expect((await repository.findOwnerIdsAfter(prefix, 2)).slice(0, 2)).toEqual([
      `${prefix}-a`,
      `${prefix}-b`,
    ]);
    expect(ids(await repository.findRemovableByUser(`${prefix}-a`, '', 10))).toEqual(mine);
    expect(ids(await repository.findRemovableByUser(`${prefix}-a`, mine[0] ?? '', 10))).toEqual(
      mine.slice(1),
    );
    expect(await repository.countByOwner(`${prefix}-a`)).toBe(2);
  });

  it('creates nothing for a deleted account', async () => {
    const userId = randomUUID();
    const parent = await make(userId);
    const { accountHash } = await import('../../../../common/utilities/account-lock.utility');
    await prisma.orm.public.DeletedAccount.create({
      accountHash: accountHash(userId),
      userId,
      eventId: 'e',
      deletedAt: new Date(),
    });

    expect(await repository.create(data(userId))).toBeNull();
    expect(await repository.createExtractedChild(data(userId), parent.id, 'a')).toBeNull();
  });
});
