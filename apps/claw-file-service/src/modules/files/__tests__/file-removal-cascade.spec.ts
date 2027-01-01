// Deleting an archive must delete everything extracted from it (production, 2026-12-03: only the parent
// row went; its children stayed, downloadable, and the Files list hides them).
//
// The REAL FilesService, FilesRepository, retention sweeper, expansion manager and disk run here. Only
// the database is a small in-memory stand-in for the Prisma calls those make.

import { type Mock, type MockedFunction, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventPattern } from '@claw/shared-types';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { FilesService } from '../services/files.service';
import { FileRemovalManager } from '../managers/file-removal.manager';
import { FileRetentionSweeperManager } from '../managers/file-retention-sweeper.manager';
import { ZipExpansionManager } from '../managers/zip-expansion.manager';
import { FilesRepository } from '../repositories/files.repository';
import { type FileChunksRepository } from '../repositories/file-chunks.repository';
import { validateAndExtractArchive } from '../../../common/utilities/archive-extraction.utility';
import { type FileRow } from '../types/files.types';
import { type ZipExtractionResult } from '../types/zip-expansion.types';
import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const { dirs } = vi.hoisted(() => ({ dirs: { storage: '', staging: '' } }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      FILE_STORAGE_PATH: dirs.storage,
      ZIP_TEMP_EXTRACTION_PATH: dirs.staging,
      FILE_RETENTION_DAYS: 0,
      FILE_RETENTION_SWEEP_CRON: '0 2 * * *',
      FILE_RETENTION_SWEEP_BATCH_LIMIT: 100,
    })),
  },
}));

vi.mock('../../../common/utilities/archive-extraction.utility', () => ({
  validateAndExtractArchive: vi.fn(),
}));

const mockedExtract = validateAndExtractArchive as MockedFunction<typeof validateAndExtractArchive>;

type Row = Record<string, unknown> & {
  id: string;
  userId: string;
  parentFileId: string | null;
  retentionExpiresAt: Date | null;
  storagePath: string;
};

type Where = {
  id?: string;
  userId?: string;
  parentFileId?: string;
  retentionExpiresAt?: { not?: null; lt?: Date };
  OR?: Array<{ retentionExpiresAt: null | { gt: Date } }>;
};

const rows = new Map<string, Row>();
let nextId = 0;

const matchesExpiry = (row: Row, where: Where): boolean => {
  const bound = where.retentionExpiresAt?.lt;
  if (bound !== undefined) {
    return row.retentionExpiresAt !== null && row.retentionExpiresAt < bound;
  }
  if (where.OR === undefined) {
    return true;
  }
  return where.OR.some(({ retentionExpiresAt }) =>
    retentionExpiresAt === null
      ? row.retentionExpiresAt === null
      : row.retentionExpiresAt !== null && row.retentionExpiresAt > retentionExpiresAt.gt,
  );
};

const select = (where: Where): Row[] =>
  [...rows.values()].filter(
    (row) =>
      (where.id === undefined || row.id === where.id) &&
      (where.userId === undefined || row.userId === where.userId) &&
      (where.parentFileId === undefined || row.parentFileId === where.parentFileId) &&
      matchesExpiry(row, where),
  );

const insert = (data: Partial<Row>): Row => {
  const id = data.id ?? `row-${String((nextId += 1))}`;
  const row = {
    parentFileId: null,
    retentionExpiresAt: null,
    extractedText: null,
    extractionError: null,
    extractionMetadata: null,
    ingestionStatus: 'PENDING',
    mimeType: 'text/plain',
    sizeBytes: 1,
    filename: `${id}.txt`,
    ...data,
    id,
  } as unknown as Row;
  rows.set(id, row);
  return row;
};

const fileModel = {
  findUnique: async ({ where }: { where: Where }) => {
    const row = select(where)[0];
    return row === undefined ? null : { ...row };
  },
  findMany: async ({ where, take }: { where: Where; take?: number }) =>
    select(where)
      .slice(0, take)
      .map((row) => ({ ...row })),
  count: async ({ where }: { where: Where }) => select(where).length,
  create: async ({ data }: { data: Partial<Row> }) => ({ ...insert(data) }),
  update: async ({ where, data }: { where: Where; data: Partial<Row> }) => {
    const row = select(where)[0];
    if (row === undefined) {
      throw new Error('P2025: record to update not found');
    }
    Object.assign(row, data);
    return { ...row };
  },
  updateMany: async ({ where, data }: { where: Where; data: Partial<Row> }) => {
    const found = select(where);
    for (const row of found) {
      Object.assign(row, data);
    }
    return { count: found.length };
  },
  delete: async ({ where }: { where: Where }) => {
    const row = select(where)[0];
    if (row === undefined) {
      throw new Error('P2025: record to delete does not exist');
    }
    rows.delete(row.id);
    return row;
  },
  deleteMany: async ({ where }: { where: Where }) => {
    const found = select(where);
    for (const row of found) {
      rows.delete(row.id);
    }
    return { count: found.length };
  },
};

const prisma = {
  file: fileModel,
  // The account lock and tombstone read every write makes (ADR-266): nobody is deleted here.
  $queryRaw: async (): Promise<unknown[]> => [],
  deletedAccount: { count: async (): Promise<number> => 0 },
  $transaction: async <T>(task: (client: unknown) => Promise<T>): Promise<T> => task(prisma),
};

const stored = (id: string, overrides: Partial<Row> = {}): Row => {
  const storagePath = path.join(dirs.storage, `${id}.bin`);
  fs.writeFileSync(storagePath, `bytes of ${id}`);
  return insert({ id, userId: 'owner', storagePath, ...overrides });
};

/** zip -> [a, nested.zip -> [deep]], plus one unrelated file of the same owner. */
const seedArchive = (retentionExpiresAt: Date | null = null): void => {
  stored('zip', { retentionExpiresAt, mimeType: 'application/zip' });
  stored('a', { parentFileId: 'zip', retentionExpiresAt });
  stored('nested', { parentFileId: 'zip', retentionExpiresAt, mimeType: 'application/zip' });
  stored('deep', { parentFileId: 'nested', retentionExpiresAt });
  stored('unrelated');
};

const inOrder = (values: string[]): string[] =>
  [...values].sort((left, right) => left.localeCompare(right));

const diskFiles = (): string[] => inOrder(fs.readdirSync(dirs.storage));

describe('removing a file removes everything extracted from it', () => {
  let repository: FilesRepository;
  let chunks: { deleteByFileId: Mock };
  let rabbit: { publish: Mock };
  let removal: FileRemovalManager;
  let service: FilesService;

  const deletedEvents = (): Array<{ fileId: string; reason: string }> =>
    rabbit.publish.mock.calls
      .filter((call) => call[0] === EventPattern.FILE_DELETED)
      .map((call) => call[1] as { fileId: string; reason: string });

  beforeEach(() => {
    rows.clear();
    dirs.storage = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-remove-storage-'));
    dirs.staging = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-remove-staging-'));
    repository = new FilesRepository(prismaDouble(prisma));
    chunks = { deleteByFileId: vi.fn().mockResolvedValue(0) };
    rabbit = { publish: vi.fn() };
    removal = new FileRemovalManager(repository, chunks as unknown as FileChunksRepository);
    service = new FilesService(
      repository,
      chunks as unknown as FileChunksRepository,
      rabbit as unknown as RabbitMQService,
      {} as never,
      {} as never,
      {} as never,
      removal,
    );
  });

  afterEach(() => {
    fs.rmSync(dirs.storage, { recursive: true, force: true });
    fs.rmSync(dirs.staging, { recursive: true, force: true });
  });

  it('deletes rows, bytes, chunks and publishes FILE_DELETED for every descendant', async () => {
    seedArchive();

    await service.deleteFile('zip', 'owner');

    expect([...rows.keys()]).toEqual(['unrelated']);
    expect(diskFiles()).toEqual(['unrelated.bin']);
    expect(inOrder(chunks.deleteByFileId.mock.calls.map((call) => String(call[0])))).toEqual([
      'a',
      'deep',
      'nested',
      'zip',
    ]);
    expect(inOrder(deletedEvents().map((event) => event.fileId))).toEqual([
      'a',
      'deep',
      'nested',
      'zip',
    ]);
    expect(deletedEvents().every((event) => event.reason === 'USER')).toBe(true);
  });

  it("never deletes another user's file, even one that names this parent", async () => {
    seedArchive();
    stored('theirs', { userId: 'someone-else', parentFileId: 'zip' });

    await service.deleteFile('zip', 'owner');

    expect(rows.has('theirs')).toBe(true);
    expect(diskFiles()).toContain('theirs.bin');
  });

  it("refuses to delete another user's archive and touches nothing", async () => {
    seedArchive();

    await expect(service.deleteFile('zip', 'someone-else')).rejects.toThrow('do not have access');

    expect(rows.size).toBe(5);
    expect(diskFiles()).toHaveLength(5);
    expect(rows.get('zip')?.retentionExpiresAt).toBeNull();
  });

  it('finishes when a disk copy is already missing', async () => {
    seedArchive();
    fs.rmSync(path.join(dirs.storage, 'deep.bin'));

    await service.deleteFile('zip', 'owner');

    expect([...rows.keys()]).toEqual(['unrelated']);
  });

  it('removes a legacy child whose path is outside the storage root', async () => {
    seedArchive();
    insert({
      id: 'legacy',
      userId: 'owner',
      parentFileId: 'zip',
      storagePath: path.join(dirs.staging, 'gone', 'legacy.txt'),
    });

    await service.deleteFile('zip', 'owner');

    expect([...rows.keys()]).toEqual(['unrelated']);
  });

  it('keeps the row and the parent when a disk delete fails, and a retry finishes', async () => {
    seedArchive();
    // A directory in place of the bytes: unlink fails with a real filesystem error.
    const blocked = path.join(dirs.storage, 'deep.bin');
    fs.rmSync(blocked);
    fs.mkdirSync(blocked);

    await expect(service.deleteFile('zip', 'owner')).rejects.toThrow();

    expect(rows.has('deep')).toBe(true);
    expect(rows.has('nested')).toBe(true);
    expect(rows.has('zip')).toBe(true);

    fs.rmdirSync(blocked);
    await service.deleteFile('zip', 'owner');

    expect([...rows.keys()]).toEqual(['unrelated']);
    expect(diskFiles()).toEqual(['unrelated.bin']);
    const ids = deletedEvents().map((event) => event.fileId);
    expect(inOrder(ids)).toEqual(['a', 'deep', 'nested', 'zip']);
  });

  it('leaves a half-removed archive expired, so the daily sweep finishes it', async () => {
    seedArchive();
    const blocked = path.join(dirs.storage, 'deep.bin');
    fs.rmSync(blocked);
    fs.mkdirSync(blocked);
    await expect(service.deleteFile('zip', 'owner')).rejects.toThrow();
    fs.rmdirSync(blocked);

    const sweeper = new FileRetentionSweeperManager(
      repository,
      rabbit as unknown as RabbitMQService,
      removal,
    );
    await sweeper.runSweep();

    expect([...rows.keys()]).toEqual(['unrelated']);
    expect(diskFiles()).toEqual(['unrelated.bin']);
  });

  it('the retention sweep removes descendants with the same events as any expired file', async () => {
    seedArchive();
    // Only the archive itself has expired.
    const zip = rows.get('zip');
    if (zip !== undefined) {
      zip.retentionExpiresAt = new Date('2020-01-01T00:00:00Z');
    }

    const sweeper = new FileRetentionSweeperManager(
      repository,
      rabbit as unknown as RabbitMQService,
      removal,
    );
    await sweeper.runSweep();

    expect([...rows.keys()]).toEqual(['unrelated']);
    expect(diskFiles()).toEqual(['unrelated.bin']);
    expect(deletedEvents()).toHaveLength(4);
    expect(deletedEvents().every((event) => event.reason === 'RETENTION')).toBe(true);
    expect(
      rabbit.publish.mock.calls.filter((call) => call[0] === EventPattern.FILE_RETENTION_EXPIRED),
    ).toHaveLength(4);
  });

  it('deleting a published copy goes through the same removal', async () => {
    seedArchive();

    await service.deletePublishedCopy('zip');

    expect([...rows.keys()]).toEqual(['unrelated']);
    expect(deletedEvents()).toHaveLength(0);
  });

  it('no child appears after the parent is deleted while it is still expanding', async () => {
    const parent = stored('zip', { mimeType: 'application/zip' });
    mockedExtract.mockImplementation(async (_zip, destDir): Promise<ZipExtractionResult> => {
      const entries = ['one.txt', 'two.txt', 'three.txt'].map((archivePath) => {
        const out = path.join(destDir, archivePath);
        fs.writeFileSync(out, archivePath);
        return { path: out, archivePath, sizeBytes: archivePath.length, mimeType: 'text/plain' };
      });
      return {
        entries,
        skippedEntries: [],
        totalExtractedBytes: 20,
        fileEntryCount: 3,
        encryptedEntryCount: 0,
      };
    });
    const processing = {
      updateIngestionStatus: vi.fn(),
      // The user deletes the archive while its first entry is being read.
      processFile: vi.fn(async () => {
        if (rows.has('zip')) {
          await service.deleteFile('zip', 'owner');
        }
      }),
    };
    const expansion = new ZipExpansionManager(
      { runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }) } as never,
      repository,
      chunks as unknown as FileChunksRepository,
      processing as never,
      rabbit as unknown as RabbitMQService,
      createDefaultSettingsReader(),
    );

    await expect(expansion.expandArchive(parent as unknown as FileRow)).resolves.toBeUndefined();

    expect(rows.size).toBe(0);
    expect(diskFiles()).toEqual([]);
    expect(processing.processFile).toHaveBeenCalledTimes(1);
    expect(
      rabbit.publish.mock.calls.filter((call) => call[0] === EventPattern.FILE_ARCHIVE_EXPANDED),
    ).toHaveLength(0);
    expect(
      rabbit.publish.mock.calls.filter((call) => call[0] === EventPattern.FILE_FAILED),
    ).toHaveLength(0);
  });
});
