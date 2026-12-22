import { validateHeaderValue } from 'node:http';

import { type Mock, vi } from 'vitest';
// Slice D backend 3 — lifecycle event publisher unit tests.
//
// Verifies that FilesService and FileRetentionSweeperManager publish the
// canonical lifecycle events (FILE_UPLOAD_STARTED, FILE_UPLOAD_COMPLETED,
// FILE_DOWNLOADED, FILE_DELETED, FILE_RETENTION_EXPIRED) at the correct
// points in their flows, with the correct payload shape and metadata
// (downloadMethod, deletion reason, etc.).
//
// All filesystem, DB, and AppConfig dependencies are mocked so the publisher
// behaviour is exercised in isolation.

import { type Response } from 'express';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { FilesService } from '../files.service';
import { type FileProcessingContract } from '../../types/zip-expansion.types';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';
import { type FileSecurityManager } from '../../managers/file-security.manager';
import { FileRetentionSweeperManager } from '../../managers/file-retention-sweeper.manager';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';
import { FileRemovalManager } from '../../managers/file-removal.manager';

vi.mock('../../../../common/utilities', () => {
  const saveFile = vi.fn().mockReturnValue('/data/uploads/test-file.txt');
  return {
    verifyAccessToken: vi.fn(),
    saveFile,
    writeStoredFile: vi.fn(async (name: string, content: Buffer) => saveFile(name, content)),
    deleteFile: vi.fn(),
    readFile: vi.fn().mockReturnValue(Buffer.from('test content')),
    openStoredFile: vi.fn().mockResolvedValue({ stream: 'stored-stream', sizeBytes: 12 }),
    sendStoredFile: vi.fn().mockResolvedValue(void 0),
  };
});

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      FILE_RETENTION_DAYS: 0,
      FILE_RETENTION_SWEEP_CRON: '0 2 * * *',
      FILE_RETENTION_SWEEP_BATCH_LIMIT: 5,
    })),
  },
}));

const {
  deleteFile: mockedDeleteFile,
  readFile: mockedReadFile,
  openStoredFile: mockedOpenStoredFile,
  sendStoredFile: mockedSendStoredFile,
} = (await vi.importMock('../../../../common/utilities')) as {
  deleteFile: Mock;
  readFile: Mock;
  openStoredFile: Mock;
  sendStoredFile: Mock;
};

const buildFile = (overrides: Partial<File> = {}): File =>
  ({
    id: 'file-1',
    userId: 'user-1',
    filename: 'doc.txt',
    mimeType: 'text/plain',
    sizeBytes: 1024,
    storagePath: '/data/uploads/doc.txt',
    content: null,
    ingestionStatus: FileIngestionStatus.PENDING,
    retentionExpiresAt: new Date('2026-01-01T00:00:00Z'),
    parentFileId: null,
    isExtracted: false,
    extractionMetadata: null,
    createdAt: new Date('2025-12-01T00:00:00Z'),
    updatedAt: new Date('2025-12-01T00:00:00Z'),
    ...overrides,
  }) as unknown as File;

const mockFilesRepository = (): Record<keyof FilesRepository, Mock> => ({
  create: vi.fn(),
  saveVideoExtractionResult: vi.fn(),
  findById: vi.fn(),
  findRowById: vi.fn(),
  findStoredContent: vi.fn().mockResolvedValue(null),
  hasStoredContent: vi.fn().mockResolvedValue(false),
  findPlaceholderIds: vi.fn().mockResolvedValue(new Set<string>()),
  findAll: vi.fn(),
  updateIngestionStatus: vi.fn(),
  saveExtractionResult: vi.fn(),
  countAll: vi.fn(),
  findExpiredBefore: vi.fn(),
  findStaleProcessingBefore: vi.fn().mockResolvedValue([]),
  markForRemoval: vi.fn(),
  findChildrenForRemoval: vi.fn(),
  deleteIfPresent: vi.fn(),
  isLiveRow: vi.fn(),
  createExtractedChild: vi.fn(),
  recordExtractionMetadata: vi.fn(),
  findExtractionState: vi.fn(),
  findExtractedText: vi.fn(),
  countChildrenByParent: vi.fn().mockResolvedValue(new Map()),
  findArchiveParent: vi.fn(),
  findArchiveChildren: vi.fn(),
  countArchiveChildren: vi.fn(),
  findForUnlockRetry: vi.fn(),
  findStaleVideoPlaceholders: vi.fn(),
  touchVideoPlaceholder: vi.fn(),
  findPendingArchives: vi.fn(),
  findExtractedChildPaths: vi.fn(),
  findRemovableByUser: vi.fn(),
  countByOwner: vi.fn(),
  failIfUnfinished: vi.fn(),
  settleStalePending: vi.fn(),
  findArchiveChildFiles: vi.fn(),
  findArchiveState: vi.fn(),
  findOwnerIdsAfter: vi.fn(),
});

const mockFileChunksRepository = (): Record<keyof FileChunksRepository, Mock> => ({
  createMany: vi.fn(),
  findByFileId: vi.fn(),
  deleteByFileId: vi.fn(),
});

const mockRabbitMQ = (): Partial<Record<keyof RabbitMQService, Mock>> => ({
  publish: vi.fn().mockImplementation(async () => {}),
});

// Extraction is kicked off but never awaited by uploadFile; the stub keeps the
// fire-and-forget call away from the real pipeline in unit tests.
const mockProcessingManager = (): FileProcessingContract => ({
  processFile: vi.fn().mockResolvedValue(void 0),
  requestVideoProcessing: vi.fn().mockResolvedValue(void 0),
  updateIngestionStatus: vi.fn().mockResolvedValue(void 0),
});

const mockSecurityManager = (): Pick<
  FileSecurityManager,
  'runAllChecks' | 'getSanitizedFilename'
> => ({
  runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
  getSanitizedFilename: vi.fn().mockImplementation((name: string) => name),
});

describe('FilesService lifecycle events (Slice D backend 3)', () => {
  let service: FilesService;
  let filesRepo: ReturnType<typeof mockFilesRepository>;
  let chunksRepo: ReturnType<typeof mockFileChunksRepository>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;

  beforeEach(() => {
    vi.clearAllMocks();
    filesRepo = mockFilesRepository();
    chunksRepo = mockFileChunksRepository();
    rabbitMQ = mockRabbitMQ();
    service = new FilesService(
      filesRepo as unknown as FilesRepository,
      chunksRepo as unknown as FileChunksRepository,
      rabbitMQ as unknown as RabbitMQService,
      mockSecurityManager() as unknown as FileSecurityManager,
      {
        init: vi.fn(),
        receiveChunk: vi.fn(),
        getStatus: vi.fn(),
        reassemble: vi.fn(),
        declaredSizeBytes: vi.fn().mockReturnValue(1),
        cleanup: vi.fn(),
      } as never,
      mockProcessingManager(),
      new FileRemovalManager(
        filesRepo as unknown as FilesRepository,
        chunksRepo as unknown as FileChunksRepository,
      ),
    );
  });

  describe('uploadFile', () => {
    it('publishes FILE_UPLOAD_STARTED exactly once at the start of the upload', async () => {
      const created = buildFile({ sizeBytes: 5 });
      filesRepo.create.mockResolvedValue(created);

      await service.uploadFile('user-1', {
        filename: 'doc.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        content: Buffer.from('hello').toString('base64'),
      });

      // First publish call must be FILE_UPLOAD_STARTED — it fires BEFORE the row is
      // created, so its fileId is the empty-string sentinel.
      const startedCalls = rabbitMQ.publish!.mock.calls.filter(
        (call) => call[0] === EventPattern.FILE_UPLOAD_STARTED,
      );
      expect(startedCalls).toHaveLength(1);
      expect(startedCalls[0]?.[1]).toEqual(
        expect.objectContaining({
          fileId: '',
          userId: 'user-1',
          filename: 'doc.txt',
          mimeType: 'text/plain',
          sizeBytes: 5,
          timestamp: expect.any(String),
        }),
      );
    });

    it('publishes FILE_UPLOAD_COMPLETED + (deprecated) FILE_UPLOADED on success — same payload', async () => {
      const created = buildFile({ id: 'file-xyz', userId: 'user-1', sizeBytes: 5 });
      filesRepo.create.mockResolvedValue(created);

      await service.uploadFile('user-1', {
        filename: 'doc.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        content: Buffer.from('hello').toString('base64'),
      });

      const completedCalls = rabbitMQ.publish!.mock.calls.filter(
        (call) => call[0] === EventPattern.FILE_UPLOAD_COMPLETED,
      );
      const legacyCalls = rabbitMQ.publish!.mock.calls.filter(
        (call) => call[0] === EventPattern.FILE_UPLOADED,
      );

      expect(completedCalls).toHaveLength(1);
      expect(legacyCalls).toHaveLength(1);

      // Both payload shapes must be the FileUploadCompletedPayload (alias of legacy FileUploadedPayload).
      const expectedShape = expect.objectContaining({
        fileId: 'file-xyz',
        userId: 'user-1',
        fileName: 'doc.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        threadId: '',
        timestamp: expect.any(String),
      });
      expect(completedCalls[0]?.[1]).toEqual(expectedShape);
      expect(legacyCalls[0]?.[1]).toEqual(expectedShape);
    });

    it('publishes FILE_UPLOAD_STARTED before FILE_UPLOAD_COMPLETED in publish order', async () => {
      const created = buildFile({ id: 'file-order', sizeBytes: 5 });
      filesRepo.create.mockResolvedValue(created);

      await service.uploadFile('user-1', {
        filename: 'doc.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        content: Buffer.from('hello').toString('base64'),
      });

      const patterns = rabbitMQ.publish!.mock.calls.map((call) => call[0]);
      const startedIdx = patterns.indexOf(EventPattern.FILE_UPLOAD_STARTED);
      const completedIdx = patterns.indexOf(EventPattern.FILE_UPLOAD_COMPLETED);
      expect(startedIdx).toBeGreaterThanOrEqual(0);
      expect(completedIdx).toBeGreaterThan(startedIdx);
    });
  });

  describe('downloadFile', () => {
    const buildResponse = (): Response => {
      const res: Partial<Response> = {
        set: vi.fn().mockReturnThis(),
        send: vi.fn().mockReturnThis(),
      };
      return res as Response;
    };

    // The header res.set() was given; unknown first, because Express types
    // set() as taking a field name, not the object this service passes.
    const sentHeader = (res: Response, name: string): string => {
      const first: unknown = vi.mocked(res.set).mock.calls[0]?.[0];
      if (typeof first !== 'object' || first === null) return '';
      const value: unknown = (first as Record<string, unknown>)[name];
      return typeof value === 'string' ? value : '';
    };

    // A non-Latin title used to go raw into `filename="…"`; Node threw
    // ERR_INVALID_CHAR and every such AI file downloaded as a 500 (F4 matrix).
    it.each([
      ['downloadFile', 'Home Wi‑Fi Guide.pdf'],
      ['downloadFile', 'تقرير الربع.pdf'],
      ['downloadFilePublic', '季度报告.pdf'],
    ])('%s sends a legal Content-Disposition for %j', async (method, filename) => {
      filesRepo.findById.mockResolvedValue(
        buildFile({ id: 'file-u', userId: 'user-1', filename, mimeType: 'application/pdf' }),
      );
      const res = buildResponse();

      await (method === 'downloadFile'
        ? service.downloadFile('file-u', 'user-1', res)
        : service.downloadFilePublic('file-u', res));

      const header = sentHeader(res, 'Content-Disposition');
      expect(() => validateHeaderValue('Content-Disposition', header)).not.toThrow();
      expect(header).toContain(`filename*=UTF-8''${encodeURIComponent(filename)}`);
      expect(header).toMatch(/^attachment; /);
    });

    // Stress test 2026-11-29: each 45 MB download was read into memory in one blocking call.
    it.each(['downloadFile', 'downloadFilePublic'])(
      '%s streams the stored file and never reads it whole',
      async (method) => {
        filesRepo.findById.mockResolvedValue(buildFile({ id: 'file-s', userId: 'user-1' }));
        const res = buildResponse();

        await (method === 'downloadFile'
          ? service.downloadFile('file-s', 'user-1', res)
          : service.downloadFilePublic('file-s', res));

        expect(mockedOpenStoredFile).toHaveBeenCalledWith('/data/uploads/doc.txt');
        expect(mockedSendStoredFile).toHaveBeenCalledWith('stored-stream', res);
        expect(mockedReadFile).not.toHaveBeenCalled();
        expect(sentHeader(res, 'Content-Length')).toBe('12');
      },
    );

    it('shows an image inline', async () => {
      filesRepo.findById.mockResolvedValue(
        buildFile({ id: 'file-i', userId: 'user-1', filename: 'صورة.png', mimeType: 'image/png' }),
      );
      const res = buildResponse();

      await service.downloadFile('file-i', 'user-1', res);

      expect(sentHeader(res, 'Content-Disposition')).toMatch(/^inline; filename="download\.png"; /);
    });

    it('publishes FILE_DOWNLOADED with downloadMethod=BROWSER and the authenticated userId', async () => {
      const file = buildFile({ id: 'file-dl', userId: 'user-1' });
      filesRepo.findById.mockResolvedValue(file);

      await service.downloadFile('file-dl', 'user-1', buildResponse());

      const calls = rabbitMQ.publish!.mock.calls.filter(
        (call) => call[0] === EventPattern.FILE_DOWNLOADED,
      );
      expect(calls).toHaveLength(1);
      expect(calls[0]?.[1]).toEqual(
        expect.objectContaining({
          fileId: 'file-dl',
          userId: 'user-1',
          downloadedBy: 'user-1',
          downloadMethod: 'BROWSER',
          timestamp: expect.any(String),
        }),
      );
    });

    it('publishes FILE_DOWNLOADED with downloadMethod=INTERNAL_API for the public route', async () => {
      const file = buildFile({ id: 'file-internal', userId: 'user-2' });
      filesRepo.findById.mockResolvedValue(file);

      await service.downloadFilePublic('file-internal', buildResponse());

      const calls = rabbitMQ.publish!.mock.calls.filter(
        (call) => call[0] === EventPattern.FILE_DOWNLOADED,
      );
      expect(calls).toHaveLength(1);
      expect(calls[0]?.[1]).toEqual(
        expect.objectContaining({
          fileId: 'file-internal',
          userId: 'user-2',
          downloadedBy: 'system',
          downloadMethod: 'INTERNAL_API',
          timestamp: expect.any(String),
        }),
      );
    });
  });

  describe('deleteFile (user-driven)', () => {
    it("publishes FILE_DELETED with reason='USER' and deletedBy=authenticated userId", async () => {
      const file = buildFile({ id: 'file-del', userId: 'user-1', filename: 'gone.txt' });
      filesRepo.findById.mockResolvedValue(file);
      filesRepo.findChildrenForRemoval.mockResolvedValue([]);
      filesRepo.deleteIfPresent.mockResolvedValue(true);
      chunksRepo.deleteByFileId.mockResolvedValue(0);

      const shown = await service.deleteFile('file-del', 'user-1');
      expect(shown).not.toHaveProperty('content');

      const calls = rabbitMQ.publish!.mock.calls.filter(
        (call) => call[0] === EventPattern.FILE_DELETED,
      );
      expect(calls).toHaveLength(1);
      expect(calls[0]?.[1]).toEqual(
        expect.objectContaining({
          fileId: 'file-del',
          userId: 'user-1',
          filename: 'gone.txt',
          deletedBy: 'user-1',
          reason: 'USER',
          timestamp: expect.any(String),
        }),
      );
    });
  });
});

// ============================================================================
// FileRetentionSweeperManager — retention sweep must publish BOTH
// FILE_RETENTION_EXPIRED (legacy/specific) AND FILE_DELETED (reason='RETENTION')
// per reaped file so the audit-side handler covers every delete path once.
// ============================================================================

describe('FileRetentionSweeperManager retention sweep events (Slice D backend 3)', () => {
  let manager: FileRetentionSweeperManager;
  let filesRepo: ReturnType<typeof mockFilesRepository>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;

  beforeEach(() => {
    vi.clearAllMocks();
    filesRepo = mockFilesRepository();
    filesRepo.findChildrenForRemoval.mockResolvedValue([]);
    filesRepo.deleteIfPresent.mockResolvedValue(true);
    rabbitMQ = mockRabbitMQ();
    manager = new FileRetentionSweeperManager(
      filesRepo as unknown as FilesRepository,
      rabbitMQ as unknown as RabbitMQService,
      new FileRemovalManager(
        filesRepo as unknown as FilesRepository,
        mockFileChunksRepository() as unknown as FileChunksRepository,
      ),
    );
  });

  it('publishes FILE_RETENTION_EXPIRED AND FILE_DELETED (reason=RETENTION) for each reaped file', async () => {
    const f = buildFile({
      id: 'expired-1',
      userId: 'user-7',
      filename: 'old.txt',
      storagePath: '/data/uploads/old.txt',
      sizeBytes: 2048,
      retentionExpiresAt: new Date('2025-01-01T00:00:00Z'),
    });
    filesRepo.findExpiredBefore.mockResolvedValue([f]);

    await manager.runSweep();

    // Disk + DB delete happened first.
    expect(mockedDeleteFile).toHaveBeenCalledWith('/data/uploads/old.txt');
    expect(filesRepo.deleteIfPresent).toHaveBeenCalledWith('expired-1');

    // BOTH events published — 2 events per reaped file.
    const retentionCalls = rabbitMQ.publish!.mock.calls.filter(
      (call) => call[0] === EventPattern.FILE_RETENTION_EXPIRED,
    );
    const deletedCalls = rabbitMQ.publish!.mock.calls.filter(
      (call) => call[0] === EventPattern.FILE_DELETED,
    );

    expect(retentionCalls).toHaveLength(1);
    expect(retentionCalls[0]?.[1]).toEqual(
      expect.objectContaining({
        fileId: 'expired-1',
        userId: 'user-7',
        filename: 'old.txt',
        sizeBytes: 2048,
        retentionExpiresAt: expect.any(String),
        timestamp: expect.any(String),
      }),
    );

    expect(deletedCalls).toHaveLength(1);
    expect(deletedCalls[0]?.[1]).toEqual(
      expect.objectContaining({
        fileId: 'expired-1',
        userId: 'user-7',
        filename: 'old.txt',
        deletedBy: 'system',
        reason: 'RETENTION',
        timestamp: expect.any(String),
      }),
    );
  });
});
