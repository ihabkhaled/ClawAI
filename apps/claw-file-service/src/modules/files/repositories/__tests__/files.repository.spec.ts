import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { FilesRepository } from '../files.repository';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { FileIngestionStatus } from '../../../../generated/prisma';
import { FILE_METADATA_COLUMNS, FILE_ROW_COLUMNS } from '../../constants/file-columns.constants';
import type { FileCondition } from '../../types/file-columns.types';
import { effectiveIngestionStatusWhere } from '../../utilities/effective-ingestion-filter.utility';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const columns = (names: readonly string[]): Record<string, boolean> =>
  Object.fromEntries(names.map((name) => [name, true]));

/** What the test double records for a condition on its own. */
async function whereFor(condition: FileCondition): Promise<object> {
  let recorded = {};
  const prisma = prismaDouble({
    file: {
      findMany: (args: { where: object }) => {
        recorded = args.where;
        return [];
      },
    },
  });
  await prisma.orm.public.File.where(condition).all();
  return recorded;
}

describe('FilesRepository', () => {
  let repository: FilesRepository;
  let prismaMock: {
    file: {
      create: Mock;
      findUnique: Mock;
      findMany: Mock;
      update: Mock;
      updateMany: Mock;
      delete: Mock;
      deleteMany: Mock;
      count: Mock;
      groupBy: Mock;
    };
  };

  beforeEach(async () => {
    prismaMock = {
      file: {
        create: vi.fn().mockResolvedValue({ id: 'f1' }),
        findUnique: vi.fn().mockResolvedValue({ id: 'f1', chunks: [] }),
        findMany: vi.fn().mockResolvedValue([{ id: 'f1' }, { id: 'f2' }]),
        update: vi.fn().mockResolvedValue({ id: 'f1' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        delete: vi.fn().mockResolvedValue({ id: 'f1' }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(3),
        groupBy: vi.fn().mockResolvedValue([]),
      },
    };

    // The account lock and tombstone read every write makes (ADR-266): nobody is deleted here.
    const inner = {
      ...prismaMock,
      $queryRaw: vi.fn().mockResolvedValue([]),
      deletedAccount: { count: vi.fn().mockResolvedValue(0) },
    };
    const client = {
      ...prismaMock,
      $transaction: async (task: (transaction: unknown) => unknown) => task(inner),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [FilesRepository, { provide: PrismaService, useValue: prismaDouble(client) }],
    }).compile();

    repository = module.get<FilesRepository>(FilesRepository);
  });

  it('create persists via prisma', async () => {
    await repository.create({
      userId: 'u1',
      filename: 'a.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      storagePath: '/x',
    } as never);
    expect(prismaMock.file.create).toHaveBeenCalled();
  });

  // 2026-11-29: a 45 MB upload's writes pulled the whole row (base64 and text) back through pg
  // three times; six at once peaked the service near 1.5 GB. No caller reads those columns back.
  describe('writes never read the stored bytes or the text back', () => {
    it('create returns the row without its bytes, and still stores them', async () => {
      const data = {
        userId: 'u1',
        filename: 'a.txt',
        mimeType: 'text/plain',
        sizeBytes: 3,
        storagePath: '/x',
        content: 'YWJj',
      };
      await repository.create(data as never);
      expect(prismaMock.file.create).toHaveBeenCalledWith({
        data,
        select: columns(FILE_ROW_COLUMNS),
      });
    });

    it('saveExtractionResult selects the id alone', async () => {
      await repository.saveExtractionResult('f1', {
        extractedText: 'text',
        extractionError: null,
        status: FileIngestionStatus.COMPLETED,
      });
      expect(prismaMock.file.update).toHaveBeenCalledWith({
        where: { id: 'f1' },
        data: { extractedText: 'text', extractionError: null, ingestionStatus: 'COMPLETED' },
        select: { id: true },
      });
    });

    it('createExtractedChild links the entry only while the archive lives', async () => {
      await repository.createExtractedChild({ userId: 'u1' } as never, 'p1', 'dir/a.txt');
      expect(prismaMock.file.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'p1',
          userId: 'u1',
          OR: [{ retentionExpiresAt: null }, { retentionExpiresAt: { gt: expect.any(Date) } }],
        },
        data: { updatedAt: expect.any(Date) },
      });
      expect(prismaMock.file.create).toHaveBeenCalledWith({
        data: { userId: 'u1', parentFileId: 'p1', isExtracted: true, archivePath: 'dir/a.txt' },
        select: columns(FILE_ROW_COLUMNS),
      });
    });

    it('createExtractedChild creates nothing when the archive is gone or being removed', async () => {
      prismaMock.file.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        repository.createExtractedChild({ userId: 'u1' } as never, 'p1', 'dir/a.txt'),
      ).resolves.toBeNull();
      expect(prismaMock.file.create).not.toHaveBeenCalled();
    });

    it('recordExtractionMetadata selects the id alone: the parent row holds the whole upload', async () => {
      const metadata = { childFileCount: 1, totalExtractedBytes: 6 } as never;
      await repository.recordExtractionMetadata('p1', metadata);
      expect(prismaMock.file.update).toHaveBeenCalledWith({
        where: { id: 'p1' },
        data: { extractionMetadata: metadata },
        select: { id: true },
      });
    });
  });

  it('findById includes chunks ordered by chunkIndex asc', async () => {
    await repository.findById('f1');
    const argsCall = prismaMock.file.findUnique.mock.calls[0];
    expect(argsCall).toBeDefined();
    const args = argsCall?.[0];
    expect(args.where.id).toBe('f1');
    expect(args.include.chunks.orderBy).toEqual({ chunkIndex: 'asc' });
  });

  it('findById with metadataOnly reads neither the bytes, the text nor the chunks', async () => {
    await repository.findById('f1', { metadataOnly: true });
    expect(prismaMock.file.findUnique).toHaveBeenCalledWith({
      where: { id: 'f1' },
      select: columns(FILE_METADATA_COLUMNS),
    });
  });

  it('findRowById keeps the text but never the bytes or the chunks', async () => {
    await repository.findRowById('f1');
    expect(prismaMock.file.findUnique).toHaveBeenCalledWith({
      where: { id: 'f1' },
      select: columns(FILE_ROW_COLUMNS),
    });
  });

  it('findStoredContent reads the stored bytes alone', async () => {
    prismaMock.file.findUnique.mockResolvedValue({ content: 'QUJD' });
    await expect(repository.findStoredContent('f1')).resolves.toBe('QUJD');
    expect(prismaMock.file.findUnique).toHaveBeenCalledWith({
      where: { id: 'f1' },
      select: { content: true },
    });
  });

  describe('findPlaceholderIds', () => {
    it('lets the database check the marker and returns ids only', async () => {
      prismaMock.file.findMany.mockResolvedValue([{ id: 'f2' }]);
      await expect(repository.findPlaceholderIds(['f1', 'f2'])).resolves.toEqual(new Set(['f2']));
      expect(prismaMock.file.findMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['f1', 'f2'] },
          OR: [
            { mimeType: { startsWith: 'video/' }, extractedText: { startsWith: '[Video file: ' } },
            { mimeType: { startsWith: 'audio/' }, extractedText: { startsWith: '[Audio file: ' } },
          ],
        },
        select: { id: true },
      });
    });

    it('asks nothing for an empty page', async () => {
      await expect(repository.findPlaceholderIds([])).resolves.toEqual(new Set());
      expect(prismaMock.file.findMany).not.toHaveBeenCalled();
    });
  });

  describe('saveVideoExtractionResult (conditional, pack section 72)', () => {
    const write = {
      extractedText: null,
      extractionError: 'Processing was cancelled.',
      status: FileIngestionStatus.FAILED,
      metadata: { media: { sizeBytes: 1, processedAt: '2026-09-25T00:00:00Z' } },
    };

    it('writes only while the row is still the awaiting placeholder', async () => {
      await expect(repository.saveVideoExtractionResult('f1', write)).resolves.toBe(true);
      const args = prismaMock.file.updateMany.mock.calls[0]?.[0];
      expect(args.where).toEqual({
        id: 'f1',
        ingestionStatus: FileIngestionStatus.COMPLETED,
        extractionError: null,
        extractedText: { startsWith: '[Video file: ' },
      });
      expect(args.data).toMatchObject({
        extractionError: 'Processing was cancelled.',
        ingestionStatus: FileIngestionStatus.FAILED,
      });
      expect(prismaMock.file.update).not.toHaveBeenCalled();
    });

    it('reports false when the row already settled (a late job, or a lost cancel race)', async () => {
      prismaMock.file.updateMany.mockResolvedValue({ count: 0 });
      await expect(repository.saveVideoExtractionResult('f1', write)).resolves.toBe(false);
    });
  });

  describe('failIfUnfinished', () => {
    it('ends the row only while it is PENDING or PROCESSING', async () => {
      const wrote = await repository.failIfUnfinished('f1', 'reason');

      expect(prismaMock.file.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'f1',
          ingestionStatus: { in: [FileIngestionStatus.PENDING, FileIngestionStatus.PROCESSING] },
        },
        data: { extractionError: 'reason', ingestionStatus: FileIngestionStatus.FAILED },
      });
      expect(wrote).toBe(true);
    });

    it('reports false when the row had already finished', async () => {
      prismaMock.file.updateMany.mockResolvedValue({ count: 0 });

      expect(await repository.failIfUnfinished('f1', 'reason')).toBe(false);
    });
  });

  describe('settleStalePending', () => {
    const cutoff = new Date('2026-12-01T00:00:00Z');

    it('ends an archive FAILED with the reason and any other row COMPLETED, only while PENDING', async () => {
      prismaMock.file.findMany.mockResolvedValue([
        { id: 'zip', mimeType: 'application/zip' },
        { id: 'img-1', mimeType: 'image/png' },
        { id: 'img-2', mimeType: 'image/jpeg' },
      ]);
      prismaMock.file.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 2 });

      const outcome = await repository.settleStalePending(cutoff, 7, 'reason');

      expect(prismaMock.file.findMany).toHaveBeenCalledWith({
        where: { ingestionStatus: FileIngestionStatus.PENDING, createdAt: { lt: cutoff } },
        select: { id: true, mimeType: true },
        take: 7,
        orderBy: { createdAt: 'asc' },
      });
      expect(prismaMock.file.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: { in: ['zip'] }, ingestionStatus: FileIngestionStatus.PENDING },
        data: { extractionError: 'reason', ingestionStatus: FileIngestionStatus.FAILED },
      });
      expect(prismaMock.file.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: { in: ['img-1', 'img-2'] }, ingestionStatus: FileIngestionStatus.PENDING },
        data: { ingestionStatus: FileIngestionStatus.COMPLETED },
      });
      expect(outcome).toEqual({ failed: 1, completed: 2 });
    });

    it('writes nothing when no row is stale', async () => {
      prismaMock.file.findMany.mockResolvedValue([]);

      expect(await repository.settleStalePending(cutoff, 7, 'reason')).toEqual({
        failed: 0,
        completed: 0,
      });
      expect(prismaMock.file.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('findOwnerIdsAfter', () => {
    it('lists each owner once, in id order after the cursor, bounded', async () => {
      prismaMock.file.findMany.mockResolvedValue([{ userId: 'a' }, { userId: 'b' }]);

      expect(await repository.findOwnerIdsAfter('0', 20)).toEqual(['a', 'b']);
      expect(prismaMock.file.findMany).toHaveBeenCalledWith({
        where: { userId: { gt: '0' } },
        distinct: ['userId'],
        select: { userId: true },
        orderBy: { userId: 'asc' },
        take: 20,
      });
    });
  });

  describe('findAll', () => {
    it('paginates with skip/take and createdAt desc', async () => {
      await repository.findAll({ userId: 'u1' } as never, 2, 10);
      const argsCall = prismaMock.file.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.skip).toBe(10);
      expect(args.take).toBe(10);
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
      // The list never reads the stored bytes or the text: a 45 MB text upload is stored whole as
      // both, and one page of them took the service to 5 GB (stress test 2026-11-29).
      expect(args.select).toEqual(columns(FILE_METADATA_COLUMNS));
      expect(args.select).not.toHaveProperty('content');
      expect(args.select).not.toHaveProperty('extractedText');
    });

    it('applies the ingestionStatus filter as the EFFECTIVE status, not the stored column', async () => {
      const now = Date.parse('2026-09-25T12:00:00Z');
      await repository.findAll(
        { userId: 'u1', ingestionStatus: FileIngestionStatus.PROCESSING, now },
        1,
        20,
      );
      const argsCall = prismaMock.file.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.where.ingestionStatus).toBeUndefined();
      expect(args.where).toMatchObject(
        await whereFor(effectiveIngestionStatusWhere(FileIngestionStatus.PROCESSING, now)),
      );
      expect(args.where.OR).toBeDefined();
      expect(args.where.userId).toBe('u1');
    });

    it('counts with the same effective-status condition it lists with', async () => {
      const now = Date.parse('2026-09-25T12:00:00Z');
      const filters = { userId: 'u1', ingestionStatus: FileIngestionStatus.COMPLETED, now };
      await repository.findAll(filters, 1, 20);
      await repository.countAll(filters);
      const listed = prismaMock.file.findMany.mock.calls[0]?.[0];
      const counted = prismaMock.file.count.mock.calls[0]?.[0];
      expect(counted.where).toEqual(listed.where);
    });

    it('applies filename search filter', async () => {
      await repository.findAll({ userId: 'u1', search: 'doc' } as never, 1, 20);
      const argsCall = prismaMock.file.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.where.filename).toEqual({ contains: 'doc', mode: 'insensitive' });
    });

    it('lists top-level rows only by default, so children do not fill the page', async () => {
      await repository.findAll({ userId: 'u1' } as never, 1, 20);
      const args = prismaMock.file.findMany.mock.calls[0]?.[0];
      expect(args.where.parentFileId).toBeNull();
    });

    it("lists one archive's children when a parent is named", async () => {
      await repository.findAll({ userId: 'u1', parentFileId: 'zip-1' } as never, 1, 20);
      const args = prismaMock.file.findMany.mock.calls[0]?.[0];
      expect(args.where).toMatchObject({ userId: 'u1', parentFileId: 'zip-1' });
    });

    it('leaves image masks out of the list and its count', async () => {
      await repository.findAll({ userId: 'u1' } as never, 1, 20);
      await repository.countAll({ userId: 'u1' } as never);

      expect(prismaMock.file.findMany.mock.calls[0]?.[0].where.purpose).toBe('LIBRARY');
      expect(prismaMock.file.count.mock.calls[0]?.[0].where.purpose).toBe('LIBRARY');
    });

    it('always scopes by userId', async () => {
      await repository.findAll({ userId: 'u1' } as never, 1, 20);
      const argsCall = prismaMock.file.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.where.userId).toBe('u1');
    });
  });

  it('updateIngestionStatus updates via prisma', async () => {
    await repository.updateIngestionStatus('f1', 'COMPLETED' as never);
    expect(prismaMock.file.update).toHaveBeenCalledWith({
      where: { id: 'f1' },
      data: { ingestionStatus: 'COMPLETED' },
      select: { id: true },
    });
  });

  it('deleteIfPresent says whether this call removed the row', async () => {
    await expect(repository.deleteIfPresent('f1')).resolves.toBe(true);
    prismaMock.file.deleteMany.mockResolvedValue({ count: 0 });
    await expect(repository.deleteIfPresent('f1')).resolves.toBe(false);
    expect(prismaMock.file.deleteMany).toHaveBeenCalledWith({ where: { id: 'f1' } });
  });

  it('markForRemoval expires the row', async () => {
    await repository.markForRemoval('f1');
    expect(prismaMock.file.updateMany).toHaveBeenCalledWith({
      where: { id: 'f1' },
      data: { retentionExpiresAt: new Date(0) },
    });
  });

  it('findChildrenForRemoval follows only the owner rows and never reads bytes or text', async () => {
    await repository.findChildrenForRemoval('p1', 'u1');
    const args = prismaMock.file.findMany.mock.calls[0]?.[0];
    expect(args.where).toEqual({ parentFileId: 'p1', userId: 'u1' });
    expect(args.select).not.toHaveProperty('content');
    expect(args.select).not.toHaveProperty('extractedText');
  });

  describe('archive reads', () => {
    it('countChildrenByParent groups by parent and skips the query for no ids', async () => {
      expect((await repository.countChildrenByParent([])).size).toBe(0);
      expect(prismaMock.file.groupBy).not.toHaveBeenCalled();

      prismaMock.file.groupBy.mockResolvedValue([
        { parentFileId: 'zip-1', _count: { _all: 4 } },
        { parentFileId: null, _count: { _all: 9 } },
      ]);
      const counts = await repository.countChildrenByParent(['zip-1', 'f2']);

      expect(prismaMock.file.groupBy).toHaveBeenCalledWith({
        by: ['parentFileId'],
        where: { parentFileId: { in: ['zip-1', 'f2'] } },
        _count: { _all: true },
      });
      expect([...counts.entries()]).toEqual([['zip-1', 4]]);
    });

    it('findArchiveParent never selects the original bytes', async () => {
      await repository.findArchiveParent('zip-1');
      const args = prismaMock.file.findUnique.mock.calls[0]?.[0];
      expect(args.where).toEqual({ id: 'zip-1' });
      expect(args.select.content).toBeUndefined();
      expect(args.select.extractedText).toBe(true);
    });

    it('findArchiveChildren is path-ordered and capped', async () => {
      await repository.findArchiveChildren('zip-1', 50);
      const args = prismaMock.file.findMany.mock.calls[0]?.[0];
      expect(args.where).toEqual({ parentFileId: 'zip-1' });
      expect(args.orderBy).toEqual({ archivePath: 'asc' });
      expect(args.take).toBe(50);
      expect(args.select.content).toBeUndefined();
    });

    it('countArchiveChildren counts one parent', async () => {
      await repository.countArchiveChildren('zip-1');
      expect(prismaMock.file.count).toHaveBeenCalledWith({ where: { parentFileId: 'zip-1' } });
    });
  });

  it('countAll returns count from prisma', async () => {
    const result = await repository.countAll({ userId: 'u1' } as never);
    expect(result).toBe(3);
  });
});
