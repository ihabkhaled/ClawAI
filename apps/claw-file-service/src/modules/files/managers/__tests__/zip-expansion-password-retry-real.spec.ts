// A password retry on a REAL partly encrypted ZIP, opened by the real 7-Zip engine (ZipCrypto and
// AES). Only the database, ClamAV and RabbitMQ are faked; the faked database is a small in-memory
// store with the real semantics (one row per child, lookup by parent and owner), so a duplicated
// entry shows up as a second row, not as a mock call count.
//
// Why it exists: the retry used to be covered only by a fake extractor that handed back the same
// `archivePath` strings on both runs. The strings the real engine returns on the second run are
// what the "already extracted" lookup has to match.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { type Mock, vi } from 'vitest';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { ZipExpansionManager } from '../zip-expansion.manager';
import { type FileSecurityManager } from '../file-security.manager';
import { type FileProcessingManager } from '../file-processing.manager';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';
import { BusinessException } from '../../../../common/errors/business.exception';
import { buildWithSevenZip } from '../../../../common/utilities/__tests__/__fixtures__/archive-fixtures';
import {
  ARCHIVE_ENCRYPTED_ERROR_CODE,
  ARCHIVE_WRONG_PASSWORD_ERROR_CODE,
} from '../../constants/zip-expansion.constants';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';

const { dirs } = vi.hoisted(() => ({ dirs: { storage: '', staging: '', source: '' } }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      ZIP_TEMP_EXTRACTION_PATH: dirs.staging,
      FILE_STORAGE_PATH: dirs.storage,
    })),
  },
}));

const PASSWORD = 'correct horse battery';
const METHODS = ['ZipCrypto', 'AES256'];
const USER = 'user-1';
const PARENT = 'parent-file-id';

type Saved = {
  extractedText: string | null;
  extractionError: string | null;
  status: FileIngestionStatus;
  metadata: unknown;
};

describe.each(METHODS)('a password retry on a real ZIP encrypted with %s', (method) => {
  let manager: ZipExpansionManager;
  let children: File[];
  let parent: Saved;
  let childText: Map<string, string>;
  let rabbitMQ: { publish: Mock };
  let archiveFile: string;

  /** The parent row as the controller would read it for the next retry. */
  const parentRow = (): File =>
    ({
      id: PARENT,
      userId: USER,
      filename: 'locked.zip',
      mimeType: 'application/zip',
      sizeBytes: 1024,
      storagePath: archiveFile,
      content: null,
      extractedText: parent.extractedText,
      extractionError: parent.extractionError,
      ingestionStatus: parent.status,
      retentionExpiresAt: null,
      parentFileId: null,
      isExtracted: false,
      archivePath: null,
      extractionMetadata: parent.metadata,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    }) as unknown as File;

  const buildMixed = async (): Promise<Buffer> => {
    const plain = await buildWithSevenZip('zip', {
      'public.txt': 'the public text',
      'docs/notes.txt': 'the public notes',
      'café/résumé.txt': 'the unicode notes',
      'مستند/ملف.txt': 'the arabic notes',
    });
    return buildWithSevenZip(
      'zip',
      { 'docs/secret.txt': 'the secret text', 'keys/api.txt': 'the key text' },
      [`-p${PASSWORD}`, `-mem=${method}`],
      plain,
    );
  };

  const paths = (): string[] => children.map((child) => child.archivePath ?? '').sort();

  beforeEach(async () => {
    dirs.storage = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-pwretry-storage-'));
    dirs.staging = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-pwretry-staging-'));
    dirs.source = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-pwretry-source-'));
    archiveFile = path.join(dirs.source, 'locked.zip');
    fs.writeFileSync(archiveFile, await buildMixed());

    children = [];
    childText = new Map();
    parent = {
      extractedText: null,
      extractionError: null,
      status: FileIngestionStatus.PENDING,
      metadata: null,
    };
    rabbitMQ = { publish: vi.fn() };

    const filesRepo = {
      createExtractedChild: vi.fn(
        async (data: Partial<File>, parentFileId: string, archivePath: string) => {
          const child = {
            ...data,
            id: `child-${String(children.length + 1)}`,
            parentFileId,
            archivePath,
            isExtracted: true,
            content: null,
          } as unknown as File;
          children.push(child);
          return child;
        },
      ),
      isLiveRow: vi.fn().mockResolvedValue(true),
      findExtractedChildPaths: vi.fn(async (parentFileId: string, userId: string) =>
        children
          .filter((child) => child.parentFileId === parentFileId && child.userId === userId)
          .map((child) => ({ id: child.id, archivePath: child.archivePath })),
      ),
      recordExtractionMetadata: vi.fn(async (id: string, metadata: unknown) => {
        if (id === PARENT) parent.metadata = metadata;
      }),
      saveExtractionResult: vi.fn(
        async (
          id: string,
          result: {
            extractedText: string | null;
            extractionError: string | null;
            status: FileIngestionStatus;
          },
        ) => {
          if (id === PARENT) parent = { ...parent, ...result };
          else if (result.extractedText !== null) childText.set(id, result.extractedText);
        },
      ),
      findExtractionState: vi.fn(async (id: string) => ({
        mimeType: 'text/plain',
        extractedText: childText.get(id) ?? null,
        extractionError: null,
        ingestionStatus: FileIngestionStatus.COMPLETED,
      })),
      findExtractedText: vi.fn(async (id: string) => childText.get(id) ?? null),
    };

    manager = new ZipExpansionManager(
      {
        runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
      } as unknown as FileSecurityManager,
      filesRepo as unknown as FilesRepository,
      { deleteByFileId: vi.fn().mockResolvedValue(0) } as unknown as FileChunksRepository,
      {
        processFile: vi.fn(async (child: File) => {
          childText.set(child.id, fs.readFileSync(child.storagePath, 'utf8'));
        }),
        updateIngestionStatus: vi.fn(),
      } as unknown as FileProcessingManager,
      rabbitMQ as unknown as RabbitMQService,
      createDefaultSettingsReader(),
    );
  });

  afterEach(() => {
    for (const dir of [dirs.storage, dirs.staging, dirs.source]) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const firstUpload = async (): Promise<void> => {
    await manager.expandArchive(parentRow());
  };
  const retry = (password: string): Promise<void> =>
    manager.expandArchive(parentRow(), undefined, password, 1);
  const readableOnly = ['café/résumé.txt', 'docs/notes.txt', 'public.txt', 'مستند/ملف.txt'].sort();
  const everything = [...readableOnly, 'docs/secret.txt', 'keys/api.txt'].sort();

  it('opens only the readable entries before any password', async () => {
    await firstUpload();

    expect(paths()).toEqual(readableOnly);
    expect(parent.extractionError?.startsWith(`${ARCHIVE_ENCRYPTED_ERROR_CODE}:`)).toBe(true);
  });

  it('adds only the unlocked entries when the right password arrives', async () => {
    await firstUpload();
    const before = children.map((child) => child.id);

    await retry(PASSWORD);

    expect(paths()).toEqual(everything);
    expect(children.slice(0, before.length).map((child) => child.id)).toEqual(before);
    expect(fs.readdirSync(dirs.storage)).toHaveLength(everything.length);
    expect(parent.status).toBe(FileIngestionStatus.COMPLETED);
    expect(parent.extractionError).toBeNull();
    expect(parent.extractedText).toContain('the secret text');
    expect(parent.extractedText).toContain('the public text');
  });

  it('adds nothing after a wrong password and restores the row', async () => {
    await firstUpload();
    const rowBefore = { ...parent };

    const error = await retry('not the password').then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(BusinessException);
    expect((error as BusinessException).code).toBe(ARCHIVE_WRONG_PASSWORD_ERROR_CODE);
    expect(paths()).toEqual(readableOnly);
    expect(parent.status).toBe(rowBefore.status);
    expect(parent.extractionError).toBe(rowBefore.extractionError);
    expect(parent.extractedText).toBe(rowBefore.extractedText);
  });

  it('adds each entry once after a wrong password and then the right one', async () => {
    await firstUpload();
    await retry('not the password').catch(() => 0);

    await retry(PASSWORD);

    expect(paths()).toEqual(everything);
    expect(new Set(paths()).size).toBe(paths().length);
  });

  it('adds each entry once when two retries run back to back', async () => {
    await firstUpload();

    await Promise.all([retry(PASSWORD), retry(PASSWORD)]);

    expect(new Set(paths()).size).toBe(paths().length);
    expect(paths()).toEqual(everything);
  });
});
