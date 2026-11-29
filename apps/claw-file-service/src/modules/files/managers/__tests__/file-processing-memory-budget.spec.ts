// 2026-11-29: extracting a 45 MB text holds its bytes, its decoded text and the database driver's
// copies of both. Six extractions together peaked the service near 1.5 GB, so each one waits for
// its place in the same memory budget the upload completion uses.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { FileProcessingManager } from '../file-processing.manager';
import { type ZipExpansionManager } from '../zip-expansion.manager';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';
import { readStoredFile } from '../../../../common/utilities';
import { wholeFileMemoryBudget } from '../../../../common/utilities/whole-file-memory-budget.utility';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';

vi.mock('../../../../common/utilities', () => ({
  readFile: vi.fn(),
  readStoredFile: vi.fn(async () => Buffer.from('first paragraph\n\nsecond paragraph')),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ OCR_ENABLED: false })) },
}));

const MIB = 1024 * 1024;

const buildFile = (sizeBytes: number): File =>
  ({
    id: 'text-1',
    userId: 'user-1',
    filename: 'notes.txt',
    mimeType: 'text/plain',
    sizeBytes,
    storagePath: '/data/uploads/notes.txt',
    content: null,
    extractedText: null,
    extractionError: null,
    ingestionStatus: FileIngestionStatus.PENDING,
    retentionExpiresAt: null,
    parentFileId: null,
    isExtracted: false,
    extractionMetadata: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  }) as File;

describe('FileProcessingManager extracts inside the memory budget', () => {
  const filesRepository = {
    updateIngestionStatus: vi.fn().mockResolvedValue(undefined),
    saveExtractionResult: vi.fn().mockResolvedValue(undefined),
  };
  const fileChunksRepository = { createMany: vi.fn().mockResolvedValue(undefined) };
  const rabbit = {
    publish: vi.fn().mockResolvedValue(undefined),
    publishConfirmed: vi.fn().mockResolvedValue(undefined),
  };
  let manager: FileProcessingManager;

  beforeEach(() => {
    vi.clearAllMocks();
    manager = new FileProcessingManager(
      filesRepository as unknown as FilesRepository,
      fileChunksRepository as unknown as FileChunksRepository,
      rabbit as unknown as RabbitMQService,
      {} as unknown as ZipExpansionManager,
    );
  });

  it('reads nothing while the budget is full, and finishes once a place frees up', async () => {
    let release: () => void = vi.fn();
    const held = wholeFileMemoryBudget.run(
      100 * MIB,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );

    const processing = manager.processFile(buildFile(60 * MIB));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(readStoredFile).not.toHaveBeenCalled();
    expect(fileChunksRepository.createMany).not.toHaveBeenCalled();

    release();
    await held;
    await processing;

    expect(readStoredFile).toHaveBeenCalledTimes(1);
    expect(fileChunksRepository.createMany).toHaveBeenCalledWith([
      { fileId: 'text-1', chunkIndex: 0, content: 'first paragraph' },
      { fileId: 'text-1', chunkIndex: 1, content: 'second paragraph' },
    ]);
    expect(filesRepository.saveExtractionResult).toHaveBeenCalledWith('text-1', {
      extractedText: 'first paragraph\n\nsecond paragraph',
      extractionError: null,
      status: FileIngestionStatus.COMPLETED,
    });
    expect(wholeFileMemoryBudget.queued).toBe(0);
  });

  it('records a failure and frees its place when the file cannot be read', async () => {
    vi.mocked(readStoredFile).mockRejectedValueOnce(new Error('disk gone'));

    await manager.processFile(buildFile(60 * MIB));

    expect(filesRepository.saveExtractionResult).toHaveBeenCalledWith('text-1', {
      extractedText: null,
      extractionError: 'disk gone',
      status: FileIngestionStatus.FAILED,
    });
    // The place was given back: the next task of the whole budget starts at once.
    await expect(wholeFileMemoryBudget.run(100 * MIB, async () => 'next')).resolves.toBe('next');
  });
});
