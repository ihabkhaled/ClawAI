import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { wholeFileMemoryBudget } from '../../../../common/utilities/whole-file-memory-budget.utility';
import { FileProcessingManager } from '../../managers/file-processing.manager';
import { FilesRepository } from '../../repositories/files.repository';
import { FilesService } from '../files.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const STORAGE = fs.mkdtempSync(join(tmpdir(), 'claw-log-spec-'));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_RETENTION_DAYS: 0, FILE_STORAGE_PATH: STORAGE })) },
}));

// A delivered link is named after its path, and a share link's path can BE the secret.
const SECRET = 'share-token-9f8e7d6c5b4a';
const BYTES = Buffer.from('plain words from a shared link');

describe('a file name is never written to the log (ADR-315)', () => {
  const lines: string[] = [];

  beforeAll(() => {
    for (const level of ['log', 'debug', 'warn', 'error', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...parts: unknown[]) => {
        lines.push(parts.map(String).join(' '));
      });
    }
    // The wait line is part of what is checked.
    vi.spyOn(wholeFileMemoryBudget, 'wouldWait').mockReturnValue(true);
  });

  afterAll(() => {
    vi.restoreAllMocks();
    fs.rmSync(STORAGE, { recursive: true, force: true });
  });

  it('keeps the name out of every line from the scan to the extraction', async () => {
    const transaction = {
      file: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'f1',
          ...data,
        })),
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
      deletedAccount: { count: vi.fn().mockResolvedValue(0) },
    };
    const prisma = {
      $transaction: vi.fn(async (work: (tx: unknown) => unknown) => work(transaction)),
    };
    const processing = new FileProcessingManager(
      {
        updateIngestionStatus: vi.fn(),
        saveExtraction: vi.fn(),
        findById: vi.fn(),
      } as never,
      { deleteByFileId: vi.fn(), createMany: vi.fn() } as never,
      { publish: vi.fn() } as never,
      {} as never,
    );
    let extraction: Promise<void> = Promise.resolve();
    const service = new FilesService(
      new FilesRepository(prismaDouble(prisma)),
      {} as never,
      { publish: vi.fn() } as never,
      {
        runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
        getSanitizedFilename: vi.fn((name: string) => name),
      } as never,
      {} as never,
      {
        processFile: (file: never) => {
          extraction = processing.processFile(file);
          return extraction;
        },
      } as never,
      {} as never,
    );

    await service.scanBeforeUse(`${SECRET}.txt`, 'text/plain', BYTES);
    await service.createInternalFile({
      userId: 'u1',
      filename: `${SECRET}.txt`,
      mimeType: 'text/plain',
      contentBase64: BYTES.toString('base64'),
    });
    await Promise.allSettled([extraction]);

    expect(lines.join('\n')).toContain('createInternalFile');
    expect(lines.filter((line) => line.includes(SECRET))).toEqual([]);
  });
});
