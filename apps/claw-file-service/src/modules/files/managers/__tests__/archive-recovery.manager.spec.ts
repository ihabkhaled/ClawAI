// An uploaded archive waits for its turn as PENDING, in memory. A restart lost the queue and nothing
// else looked at PENDING rows, so the archive stayed "not yet" for ever.

import { type Mock, vi } from 'vitest';
import { FileIngestionStatus } from '../../../../generated/prisma';
import {
  ARCHIVE_RECOVERY_BATCH_SIZE,
  ARCHIVE_RECOVERY_MAX_BATCHES,
} from '../../constants/archive-recovery.constants';
import { EXTRACTION_INTERRUPTED_MESSAGE } from '../../constants/file-processing.constants';
import { ArchiveRecoveryManager } from '../archive-recovery.manager';
import { type FilesRepository } from '../../repositories/files.repository';
import { type ZipExpansionManager } from '../zip-expansion.manager';

type Row = {
  id: string;
  parentFileId: string | null;
  ingestionStatus: FileIngestionStatus;
  createdAt: Date;
};

const row = (id: string, overrides: Partial<Row> = {}): Row => ({
  id,
  parentFileId: null,
  ingestionStatus: FileIngestionStatus.PENDING,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

const BOOT = new Date('2026-06-01T00:00:00Z');

describe('ArchiveRecoveryManager', () => {
  let rows: Row[];
  let repo: {
    findPendingArchives: Mock;
    countArchiveChildren: Mock;
    saveExtractionResult: Mock;
  };
  let expansion: { expandArchive: Mock };
  let manager: ArchiveRecoveryManager;

  beforeEach(() => {
    rows = [];
    repo = {
      findPendingArchives: vi.fn(async (before: Date, skip: string[], limit: number) =>
        rows
          .filter(
            (item) =>
              item.ingestionStatus === FileIngestionStatus.PENDING &&
              item.createdAt < before &&
              !skip.includes(item.id),
          )
          .slice(0, limit),
      ),
      countArchiveChildren: vi.fn().mockResolvedValue(0),
      saveExtractionResult: vi.fn(
        async (id: string, result: { status: FileIngestionStatus }): Promise<void> => {
          const found = rows.find((item) => item.id === id);
          if (found) found.ingestionStatus = result.status;
        },
      ),
    };
    expansion = {
      expandArchive: vi.fn(async (file: Row) => {
        file.ingestionStatus = FileIngestionStatus.COMPLETED;
      }),
    };
    manager = new ArchiveRecoveryManager(
      repo as unknown as FilesRepository,
      expansion as unknown as ZipExpansionManager,
    );
  });

  it('expands a top-level archive that was still waiting when the service stopped, once', async () => {
    rows = [row('a')];

    await manager.recover(BOOT);
    await manager.recover(BOOT);

    expect(expansion.expandArchive).toHaveBeenCalledTimes(1);
    expect(expansion.expandArchive).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('leaves an archive uploaded after this process started to its own upload', async () => {
    rows = [row('new', { createdAt: new Date('2026-07-01T00:00:00Z') })];

    await manager.recover(BOOT);

    expect(expansion.expandArchive).not.toHaveBeenCalled();
  });

  it('closes a nested archive instead of expanding it apart from its parent', async () => {
    rows = [row('inner', { parentFileId: 'outer' })];

    await manager.recover(BOOT);

    expect(expansion.expandArchive).not.toHaveBeenCalled();
    expect(repo.saveExtractionResult).toHaveBeenCalledWith('inner', {
      extractedText: null,
      extractionError: EXTRACTION_INTERRUPTED_MESSAGE,
      status: FileIngestionStatus.FAILED,
    });
  });

  it('never expands a second time an archive that already has extracted files', async () => {
    rows = [row('half')];
    repo.countArchiveChildren.mockResolvedValue(2);

    await manager.recover(BOOT);

    expect(expansion.expandArchive).not.toHaveBeenCalled();
    expect(rows[0]?.ingestionStatus).toBe(FileIngestionStatus.FAILED);
  });

  it('expands one at a time and goes on after one that throws', async () => {
    rows = [row('boom'), row('fine')];
    let running = 0;
    let peak = 0;
    expansion.expandArchive.mockImplementation(async (file: Row) => {
      running += 1;
      peak = Math.max(peak, running);
      await Promise.resolve();
      running -= 1;
      if (file.id === 'boom') throw new Error('disk');
      file.ingestionStatus = FileIngestionStatus.COMPLETED;
    });

    await manager.recover(BOOT);

    expect(peak).toBe(1);
    expect(expansion.expandArchive).toHaveBeenCalledTimes(2);
  });

  it('is bounded: one start takes at most the batch size times the batch limit', async () => {
    const total = ARCHIVE_RECOVERY_BATCH_SIZE * ARCHIVE_RECOVERY_MAX_BATCHES + 5;
    rows = Array.from({ length: total }, (_, index) => row(`a${String(index)}`));

    await manager.recover(BOOT);

    expect(expansion.expandArchive).toHaveBeenCalledTimes(
      ARCHIVE_RECOVERY_BATCH_SIZE * ARCHIVE_RECOVERY_MAX_BATCHES,
    );
  });

  it('does not hold up the start of the service', () => {
    repo.findPendingArchives.mockReturnValue(new Promise(() => {}));

    expect(manager.onApplicationBootstrap()).toBeUndefined();
  });

  it('never throws when the database is unreachable', async () => {
    repo.findPendingArchives.mockRejectedValue(new Error('down'));

    await expect(manager.recover(BOOT)).resolves.toBeUndefined();
  });
});
