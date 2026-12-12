import { type Mock, vi } from 'vitest';
// Slice C foundation 3 — file retention sweeper unit tests.
//
// Mocks FilesRepository, RabbitMQService, the disk-delete utility and
// AppConfig so the manager can be exercised without any real filesystem,
// database, or environment dependencies.

import { EventPattern } from '@claw/shared-types';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { FileRetentionSweeperManager } from '../file-retention-sweeper.manager';
import { type FilesRepository } from '../../repositories/files.repository';
import { AppConfig } from '../../../../app/config/app.config';
import { type File } from '../../../../generated/prisma';
import { FileRemovalManager } from '../file-removal.manager';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      FILE_RETENTION_SWEEP_CRON: '0 2 * * *',
      FILE_RETENTION_SWEEP_BATCH_LIMIT: 5,
    })),
  },
}));

vi.mock('../../../../common/utilities', () => ({
  verifyAccessToken: vi.fn(),
  saveFile: vi.fn(),
  deleteFile: vi.fn(),
  readFile: vi.fn(),
}));

const { deleteFile } = (await vi.importMock('../../../../common/utilities')) as {
  deleteFile: Mock;
};

const { AppConfig: MockedAppConfig } = (await vi.importMock(
  '../../../../app/config/app.config',
)) as {
  AppConfig: { get: Mock };
};

const buildFile = (overrides: Partial<File> = {}): File =>
  ({
    id: 'file-id',
    userId: 'user-id',
    filename: 'doc.txt',
    mimeType: 'text/plain',
    sizeBytes: 1234,
    storagePath: '/data/uploads/doc.txt',
    content: null,
    ingestionStatus: 'COMPLETED',
    retentionExpiresAt: new Date('2026-01-01T00:00:00Z'),
    parentFileId: null,
    isExtracted: false,
    extractionMetadata: null,
    createdAt: new Date('2025-12-01T00:00:00Z'),
    updatedAt: new Date('2025-12-01T00:00:00Z'),
    ...overrides,
  }) as unknown as File;

const mockFilesRepository = (): Partial<Record<keyof FilesRepository, Mock>> => ({
  findExpiredBefore: vi.fn(),
  findStaleProcessingBefore: vi.fn().mockResolvedValue([]),
  settleStalePending: vi.fn().mockResolvedValue({ failed: 0, completed: 0 }),
  markForRemoval: vi.fn(),
  findChildrenForRemoval: vi.fn().mockResolvedValue([]),
  deleteIfPresent: vi.fn().mockResolvedValue(true),
});

const mockRabbitMQ = (): Partial<Record<keyof RabbitMQService, Mock>> => ({
  // vi.fn() returns undefined synchronously, which awaits to undefined.
  publish: vi.fn(),
});

describe('FileRetentionSweeperManager', () => {
  let manager: FileRetentionSweeperManager;
  let filesRepo: ReturnType<typeof mockFilesRepository>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;

  beforeEach(() => {
    vi.clearAllMocks();
    MockedAppConfig.get.mockReturnValue({
      FILE_RETENTION_SWEEP_CRON: '0 2 * * *',
      FILE_RETENTION_SWEEP_BATCH_LIMIT: 5,
    });
    filesRepo = mockFilesRepository();
    rabbitMQ = mockRabbitMQ();
    manager = new FileRetentionSweeperManager(
      filesRepo as unknown as FilesRepository,
      rabbitMQ as unknown as RabbitMQService,
      new FileRemovalManager(
        filesRepo as unknown as FilesRepository,
        {
          deleteByFileId: vi.fn(),
        } as unknown as FileChunksRepository,
      ),
    );
  });

  it('reaps every expired file in the batch (disk + DB + FILE_RETENTION_EXPIRED event per file) when expired<=limit', async () => {
    const files = [
      buildFile({ id: 'f1', storagePath: '/data/uploads/f1.txt', filename: 'f1.txt' }),
      buildFile({ id: 'f2', storagePath: '/data/uploads/f2.txt', filename: 'f2.txt' }),
      buildFile({ id: 'f3', storagePath: '/data/uploads/f3.txt', filename: 'f3.txt' }),
    ];
    filesRepo.findExpiredBefore!.mockResolvedValue(files);

    await manager.runSweep();

    expect(filesRepo.findExpiredBefore).toHaveBeenCalledTimes(1);
    const [cutoffArg, limitArg] = filesRepo.findExpiredBefore!.mock.calls[0] as [Date, number];
    expect(cutoffArg).toBeInstanceOf(Date);
    expect(limitArg).toBe(5);

    expect(deleteFile).toHaveBeenCalledTimes(3);
    expect(deleteFile).toHaveBeenNthCalledWith(1, '/data/uploads/f1.txt');
    expect(deleteFile).toHaveBeenNthCalledWith(2, '/data/uploads/f2.txt');
    expect(deleteFile).toHaveBeenNthCalledWith(3, '/data/uploads/f3.txt');

    expect(filesRepo.deleteIfPresent).toHaveBeenCalledTimes(3);
    expect(filesRepo.deleteIfPresent).toHaveBeenNthCalledWith(1, 'f1');
    expect(filesRepo.deleteIfPresent).toHaveBeenNthCalledWith(2, 'f2');
    expect(filesRepo.deleteIfPresent).toHaveBeenNthCalledWith(3, 'f3');

    // Slice D backend 3 — sweeper now publishes BOTH FILE_RETENTION_EXPIRED
    // AND the canonical FILE_DELETED (reason='RETENTION') per file, so the
    // call count is 2 × files.
    expect(rabbitMQ.publish).toHaveBeenCalledTimes(6);
    for (const [index, file] of files.entries()) {
      expect(rabbitMQ.publish).toHaveBeenNthCalledWith(
        index * 2 + 1,
        EventPattern.FILE_RETENTION_EXPIRED,
        expect.objectContaining({
          fileId: file.id,
          userId: file.userId,
          filename: file.filename,
          sizeBytes: file.sizeBytes,
          retentionExpiresAt: expect.any(String),
          timestamp: expect.any(String),
        }),
      );
      expect(rabbitMQ.publish).toHaveBeenNthCalledWith(
        index * 2 + 2,
        EventPattern.FILE_DELETED,
        expect.objectContaining({
          fileId: file.id,
          userId: file.userId,
          filename: file.filename,
          deletedBy: 'system',
          reason: 'RETENTION',
          timestamp: expect.any(String),
        }),
      );
    }
  });

  it('honours the configured batch limit and only reaps that many per tick', async () => {
    MockedAppConfig.get.mockReturnValue({
      FILE_RETENTION_SWEEP_CRON: '0 2 * * *',
      FILE_RETENTION_SWEEP_BATCH_LIMIT: 2,
    });
    // Repository is responsible for applying the limit — manager must pass it through.
    // We simulate the repo returning at most `limit` rows.
    const returned = [
      buildFile({ id: 'a', storagePath: '/data/uploads/a.txt', filename: 'a.txt' }),
      buildFile({ id: 'b', storagePath: '/data/uploads/b.txt', filename: 'b.txt' }),
    ];
    filesRepo.findExpiredBefore!.mockImplementation((_cutoff: Date, limit: number) => {
      // Mimic prisma `take: limit` — never return more than asked.
      return Promise.resolve(returned.slice(0, limit));
    });

    await manager.runSweep();

    const [, limitArg] = filesRepo.findExpiredBefore!.mock.calls[0] as [Date, number];
    expect(limitArg).toBe(2);
    expect(deleteFile).toHaveBeenCalledTimes(2);
    expect(filesRepo.deleteIfPresent).toHaveBeenCalledTimes(2);
    // 2 files × 2 events each (FILE_RETENTION_EXPIRED + FILE_DELETED) = 4.
    expect(rabbitMQ.publish).toHaveBeenCalledTimes(4);
  });

  it('keeps the DB row when disk delete throws, logs the error, and continues with the next file', async () => {
    const failing = buildFile({
      id: 'bad',
      storagePath: '/data/uploads/bad.txt',
      filename: 'bad.txt',
    });
    const good1 = buildFile({
      id: 'good1',
      storagePath: '/data/uploads/good1.txt',
      filename: 'good1.txt',
    });
    const good2 = buildFile({
      id: 'good2',
      storagePath: '/data/uploads/good2.txt',
      filename: 'good2.txt',
    });
    filesRepo.findExpiredBefore!.mockResolvedValue([failing, good1, good2]);

    deleteFile.mockImplementation((path: string) => {
      if (path === '/data/uploads/bad.txt') {
        throw new Error('EBUSY: file is locked');
      }
    });

    const errorSpy = vi.spyOn(manager['logger'], 'error').mockImplementation(() => {});

    await manager.runSweep();

    // Disk delete attempted on every file.
    expect(deleteFile).toHaveBeenCalledTimes(3);

    // DB delete + event publish skipped for the failing one.
    expect(filesRepo.deleteIfPresent).toHaveBeenCalledTimes(2);
    expect(filesRepo.deleteIfPresent).not.toHaveBeenCalledWith('bad');
    expect(filesRepo.deleteIfPresent).toHaveBeenCalledWith('good1');
    expect(filesRepo.deleteIfPresent).toHaveBeenCalledWith('good2');

    // 2 successful files × 2 events each (FILE_RETENTION_EXPIRED + FILE_DELETED) = 4.
    expect(rabbitMQ.publish).toHaveBeenCalledTimes(4);
    const publishedIds = rabbitMQ.publish!.mock.calls.map(
      (call: unknown[]) => (call[1] as { fileId: string }).fileId,
    );
    expect(publishedIds).toEqual(['good1', 'good1', 'good2', 'good2']);
    expect(publishedIds).not.toContain('bad');

    // Error logged with the failing file's id.
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('removal failed fileId=bad'));

    errorSpy.mockRestore();
  });

  it('never sweeps files whose retentionExpiresAt is null (repository excludes them via lt filter)', async () => {
    // The manager relies on the repository to filter by `retentionExpiresAt: { not: null, lt: cutoff }`.
    // From the manager's perspective: when the repository returns an empty list (because all
    // candidate rows had retentionExpiresAt === null), the sweep MUST no-op — no disk delete,
    // no DB delete, no event publish.
    filesRepo.findExpiredBefore!.mockResolvedValue([]);

    await manager.runSweep();

    // Manager passed a cutoff `Date` and the configured limit through to the repository —
    // it's the repository that enforces the `not: null` clause. So the surface the manager
    // sees for "all rows have null retention" is the same as "no expired rows": an empty array.
    expect(filesRepo.findExpiredBefore).toHaveBeenCalledTimes(1);
    expect(deleteFile).not.toHaveBeenCalled();
    expect(filesRepo.deleteIfPresent).not.toHaveBeenCalled();
    expect(rabbitMQ.publish).not.toHaveBeenCalled();
  });

  it('no-ops cleanly when there are no expired files', async () => {
    filesRepo.findExpiredBefore!.mockResolvedValue([]);

    await manager.runSweep();

    expect(filesRepo.findExpiredBefore).toHaveBeenCalledTimes(1);
    expect(deleteFile).not.toHaveBeenCalled();
    expect(filesRepo.deleteIfPresent).not.toHaveBeenCalled();
    expect(rabbitMQ.publish).not.toHaveBeenCalled();
  });

  it('uses AppConfig for the batch limit on every tick', async () => {
    filesRepo.findExpiredBefore!.mockResolvedValue([]);

    MockedAppConfig.get.mockReturnValueOnce({
      FILE_RETENTION_SWEEP_CRON: '0 2 * * *',
      FILE_RETENTION_SWEEP_BATCH_LIMIT: 17,
    });

    await manager.runSweep();

    const [, limitArg] = filesRepo.findExpiredBefore!.mock.calls[0] as [Date, number];
    expect(limitArg).toBe(17);
  });

  // Sanity check — the manager imports the AppConfig module; this keeps coverage
  // honest by referencing the imported symbol so the import is not tree-shaken.
  it('imports AppConfig', () => {
    expect(AppConfig).toBeDefined();
  });
  describe('rows that never began extraction (stale PENDING)', () => {
    it('settles them with a stated reason, bounded by the batch limit and a six hour age', async () => {
      filesRepo.findExpiredBefore!.mockResolvedValue([]);
      filesRepo.settleStalePending!.mockResolvedValue({ failed: 1, completed: 2 });
      const before = Date.now();

      await manager.runSweep();

      expect(filesRepo.settleStalePending).toHaveBeenCalledTimes(1);
      const [cutoff, limit, reason] = filesRepo.settleStalePending!.mock.calls[0] as [
        Date,
        number,
        string,
      ];
      expect(limit).toBe(5);
      expect(reason).toContain('never started');
      expect(before - cutoff.getTime()).toBeGreaterThanOrEqual(6 * 60 * 60 * 1000);
      expect(before - cutoff.getTime()).toBeLessThan(6 * 60 * 60 * 1000 + 60_000);
    });

    it('keeps the retention sweep going when ending them throws', async () => {
      filesRepo.settleStalePending!.mockRejectedValue(new Error('database down'));
      filesRepo.findExpiredBefore!.mockResolvedValue([buildFile({ id: 'f1' })]);

      await manager.runSweep();

      expect(filesRepo.deleteIfPresent).toHaveBeenCalledWith('f1');
    });
  });
});
