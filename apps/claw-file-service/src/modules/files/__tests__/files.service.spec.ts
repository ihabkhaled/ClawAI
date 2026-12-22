import * as fs from 'node:fs';
import * as path from 'node:path';
import { type Mock, vi } from 'vitest';
import { FilesService } from '../services/files.service';
import { toOwnerFileView } from '../utilities/owner-file-view.utility';
import { type FilesRepository } from '../repositories/files.repository';
import { type FileChunksRepository } from '../repositories/file-chunks.repository';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { FileIngestionStatus } from '../../../generated/prisma';
import { MAX_FILE_SIZE } from '../types/files.types';
import { FileRemovalManager } from '../managers/file-removal.manager';

vi.mock('../../../common/utilities', () => {
  const saveFile = vi.fn().mockReturnValue('/data/uploads/test-file.txt');
  return {
    verifyAccessToken: vi.fn(),
    saveFile,
    // The upload path writes without blocking; the tests keep asserting on `saveFile`.
    writeStoredFile: vi.fn(async (name: string, content: Buffer) => saveFile(name, content)),
    deleteFile: vi.fn(),
    readFile: vi.fn().mockReturnValue(Buffer.from('test content')),
  };
});

// Slice C foundation 3 — mock AppConfig so computeRetentionExpiry()
// inside uploadFile/createTextFile/uploadFileWithSecurity does not hit
// the Zod env validator in unit tests (no FILES_DATABASE_URL etc. needed).
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      FILE_RETENTION_DAYS: 0,
    })),
  },
}));

const FIXTURE_DIR = path.join(__dirname, '../../../common/utilities/__tests__/__fixtures__');

const mockFile = {
  id: 'file-1',
  userId: 'user-1',
  filename: 'test.txt',
  mimeType: 'text/plain',
  sizeBytes: 1024,
  storagePath: '/data/uploads/test-file.txt',
  content: null,
  extractedText: null,
  extractionError: null,
  ingestionStatus: FileIngestionStatus.PENDING,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockFileWithChunks = {
  ...mockFile,
  chunks: [
    {
      id: 'chunk-1',
      fileId: 'file-1',
      chunkIndex: 0,
      content: 'test content',
      createdAt: new Date(),
    },
  ],
};

const mockChunk = {
  id: 'chunk-1',
  fileId: 'file-1',
  chunkIndex: 0,
  content: 'test content',
  createdAt: new Date(),
};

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
  publish: vi.fn().mockResolvedValue(void 0),
});

describe('FilesService', () => {
  let service: FilesService;
  let filesRepo: ReturnType<typeof mockFilesRepository>;
  let chunksRepo: ReturnType<typeof mockFileChunksRepository>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;

  beforeEach(() => {
    filesRepo = mockFilesRepository();
    chunksRepo = mockFileChunksRepository();
    rabbitMQ = mockRabbitMQ();
    // Extraction is kicked off but never awaited by uploadFile; the stub keeps
    // the fire-and-forget call from touching the real pipeline in unit tests.
    const mockProcessingManager = {
      requestVideoProcessing: vi.fn().mockResolvedValue(undefined),
      processFile: vi.fn().mockResolvedValue(void 0),
      updateIngestionStatus: vi.fn().mockResolvedValue(void 0),
    };
    const mockSecurityManager = {
      runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
      getSanitizedFilename: vi.fn().mockImplementation((name: string) => name),
    };
    service = new FilesService(
      filesRepo as unknown as FilesRepository,
      chunksRepo as unknown as FileChunksRepository,
      rabbitMQ as unknown as RabbitMQService,
      mockSecurityManager as any,
      {
        init: vi.fn(),
        receiveChunk: vi.fn(),
        getStatus: vi.fn(),
        reassemble: vi.fn(),
        declaredSizeBytes: vi.fn().mockReturnValue(1),
        cleanup: vi.fn(),
      } as never,
      mockProcessingManager,
      new FileRemovalManager(
        filesRepo as unknown as FilesRepository,
        chunksRepo as unknown as FileChunksRepository,
      ),
    );
  });

  describe('uploadFile', () => {
    it.each([
      'video/mp4',
      'video/quicktime',
      'video/mov',
      'video/webm',
      'video/x-msvideo',
      'video/avi',
      'video/mpeg',
    ])('accepts the supported video MIME type %s', async (mimeType) => {
      const videoFile = {
        ...mockFile,
        filename: 'clip.bin',
        mimeType,
        content: 'AAAA',
      };
      filesRepo.create.mockResolvedValue(videoFile);

      const result = await service.uploadFile('user-1', {
        filename: 'clip.bin',
        mimeType,
        sizeBytes: 3,
        content: 'AAAA',
      });

      expect(result.mimeType).toBe(mimeType);
      expect(filesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ mimeType, content: 'AAAA' }),
      );
    });

    it.each([
      'video/x-matroska',
      'video/3gpp',
      'video/3gpp2',
      'video/x-m4v',
      'video/hevc',
      'video/h265',
    ])(
      'accepts the video MIME type %s (ffmpeg reads it; chat-service sends it as frames + transcript)',
      async (mimeType) => {
        filesRepo.create.mockResolvedValue({ ...mockFile, mimeType, content: 'AAAA' });

        await service.uploadFile('user-1', {
          filename: 'clip.bin',
          mimeType,
          sizeBytes: 3,
          content: 'AAAA',
        });

        expect(filesRepo.create).toHaveBeenCalledWith(expect.objectContaining({ mimeType }));
      },
    );

    it.each(['image/heic', 'image/heif', 'image/avif', 'image/tiff', 'image/bmp'])(
      'accepts the image MIME type %s at the validation gate',
      async (mimeType) => {
        // Bytes that are not that image: the gate passes, the converter then refuses them
        // with its own readable 422 (covered below), never a vague MIME rejection.
        await expect(
          service.uploadFile('user-1', {
            filename: 'photo.bin',
            mimeType,
            sizeBytes: 3,
            content: 'AAAA',
          }),
        ).rejects.toMatchObject({ code: 'IMAGE_DECODE_FAILED' });
      },
    );

    it('stores an iPhone HEIC as the JPEG every model can read', async () => {
      const heic = fs.readFileSync(path.join(FIXTURE_DIR, 'sample.heic'));
      filesRepo.create.mockImplementation((data: Record<string, unknown>) =>
        Promise.resolve({ ...mockFile, ...data, id: 'file-heic' }),
      );

      const result = await service.uploadFile('user-1', {
        filename: 'IMG_0001.HEIC',
        mimeType: 'image/heic',
        sizeBytes: heic.length,
        content: heic.toString('base64'),
      });

      expect(result.mimeType).toBe('image/jpeg');
      expect(result.filename).toBe('IMG_0001.jpg');
      const created = filesRepo.create.mock.calls[0]?.[0] as { content: string; sizeBytes: number };
      expect(Buffer.from(created.content, 'base64').subarray(0, 3)).toEqual(
        Buffer.from([0xff, 0xd8, 0xff]),
      );
      expect(created.sizeBytes).toBe(Buffer.from(created.content, 'base64').length);
    });

    it('answers a corrupt HEIC with a readable 422, not a stored unreadable row', async () => {
      await expect(
        service.uploadFile('user-1', {
          filename: 'broken.heic',
          mimeType: 'image/heic',
          sizeBytes: 11,
          content: Buffer.from('not a heic!').toString('base64'),
        }),
      ).rejects.toMatchObject({ code: 'IMAGE_DECODE_FAILED' });
      expect(filesRepo.create).not.toHaveBeenCalled();
    });

    it.each(['video/ogg'])('rejects the unsupported video MIME type %s', async (mimeType) => {
      await expect(
        service.uploadFile('user-1', {
          filename: 'clip.bin',
          mimeType,
          sizeBytes: 3,
          content: 'AAAA',
        }),
      ).rejects.toThrow(BusinessException);
    });

    it('should upload a file and publish event', async () => {
      filesRepo.create.mockResolvedValue(mockFile);

      const result = await service.uploadFile('user-1', {
        filename: 'test.txt',
        mimeType: 'text/plain',
        sizeBytes: 12,
        content: Buffer.from('test content').toString('base64'),
      });

      // The owner gets metadata only; the bytes are still stored.
      expect(result).toEqual(toOwnerFileView(mockFile));
      expect(filesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          filename: 'test.txt',
          mimeType: 'text/plain',
          sizeBytes: 12,
        }),
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.FILE_UPLOADED,
        expect.objectContaining({
          fileId: 'file-1',
          userId: 'user-1',
        }),
      );
    });

    it('should store file content when provided', async () => {
      const fileWithContent = { ...mockFile, content: 'SGVsbG8=' };
      filesRepo.create.mockResolvedValue(fileWithContent);

      await service.uploadFile('user-1', {
        filename: 'test.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        content: 'SGVsbG8=',
      });

      expect(filesRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ content: 'SGVsbG8=' }),
      );
    });

    it('should reject invalid MIME type', async () => {
      await expect(
        service.uploadFile('user-1', {
          filename: 'test.exe',
          mimeType: 'application/x-executable' as 'text/plain',
          sizeBytes: 1024,
        }),
      ).rejects.toThrow(BusinessException);
    });

    it('should reject file exceeding size limit', async () => {
      await expect(
        service.uploadFile('user-1', {
          filename: 'test.txt',
          mimeType: 'text/plain',
          sizeBytes: 60 * 1024 * 1024, // 60MB
        }),
      ).rejects.toThrow(BusinessException);
    });

    it('rejects decoded content that exceeds the file limit despite small declared metadata', async () => {
      const oversizedContent = Buffer.alloc(MAX_FILE_SIZE + 1).toString('base64');

      await expect(
        service.uploadFile('user-1', {
          filename: 'oversized.txt',
          mimeType: 'text/plain',
          sizeBytes: 1,
          content: oversizedContent,
        }),
      ).rejects.toThrow(BusinessException);
    });

    it('rejects size metadata that does not match the decoded content', async () => {
      await expect(
        service.uploadFile('user-1', {
          filename: 'mismatch.txt',
          mimeType: 'text/plain',
          sizeBytes: 100,
          content: Buffer.from('small').toString('base64'),
        }),
      ).rejects.toMatchObject({ code: 'FILE_SIZE_MISMATCH' });
    });
  });

  describe('getFiles', () => {
    it('should return paginated files', async () => {
      filesRepo.findAll.mockResolvedValue([mockFile]);
      filesRepo.countAll.mockResolvedValue(1);

      const result = await service.getFiles('user-1', {
        page: 1,
        limit: 20,
      });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      expect(result.meta.page).toBe(1);
      expect(result.meta.totalPages).toBe(1);
    });

    it('should pass filters to repository', async () => {
      filesRepo.findAll.mockResolvedValue([]);
      filesRepo.countAll.mockResolvedValue(0);

      await service.getFiles('user-1', {
        page: 1,
        limit: 20,
        ingestionStatus: FileIngestionStatus.COMPLETED,
        search: 'test',
      });

      expect(filesRepo.findAll).toHaveBeenCalledWith(
        {
          userId: 'user-1',
          ingestionStatus: FileIngestionStatus.COMPLETED,
          // The clock the effective-status filter AND the shown status share.
          now: expect.any(Number),
          search: 'test',
          parentFileId: null,
        },
        1,
        20,
      );
      const listed = filesRepo.findAll.mock.calls[0]?.[0];
      const counted = filesRepo.countAll.mock.calls[0]?.[0];
      expect(counted).toEqual(listed);
    });

    it("lists an archive's children when a parent is named", async () => {
      filesRepo.findAll.mockResolvedValue([]);
      filesRepo.countAll.mockResolvedValue(0);

      await service.getFiles('user-1', { page: 1, limit: 20, parentId: 'zip-1' });

      expect(filesRepo.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', parentFileId: 'zip-1' }),
        1,
        20,
      );
    });

    it('marks each row with how many files were extracted from it', async () => {
      filesRepo.findAll.mockResolvedValue([mockFile, { ...mockFile, id: 'file-2' }]);
      filesRepo.countAll.mockResolvedValue(2);
      filesRepo.countChildrenByParent.mockResolvedValue(new Map([['file-2', 7]]));

      const result = await service.getFiles('user-1', { page: 1, limit: 20 });

      expect(filesRepo.countChildrenByParent).toHaveBeenCalledWith(['file-1', 'file-2']);
      expect(result.data.map((row) => row.childCount)).toEqual([0, 7]);
    });
  });

  describe('getFile', () => {
    it('should return file when found and owned by user', async () => {
      filesRepo.findById.mockResolvedValue(mockFileWithChunks);

      const result = await service.getFile('file-1', 'user-1');

      expect(result.id).toBe('file-1');
    });

    it('should throw EntityNotFoundException when not found', async () => {
      filesRepo.findById.mockResolvedValue(null);

      await expect(service.getFile('nonexistent', 'user-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('should throw BusinessException when user does not own file', async () => {
      filesRepo.findById.mockResolvedValue(mockFileWithChunks);

      await expect(service.getFile('file-1', 'other-user')).rejects.toThrow(BusinessException);
    });
  });

  describe('getFileContent', () => {
    it('returns only the owned file content contract', async () => {
      filesRepo.findRowById.mockResolvedValue(mockFile);
      filesRepo.findStoredContent.mockResolvedValue(
        Buffer.from('private tenant content').toString('base64'),
      );

      const result = await service.getFileContent('file-1', 'user-1');

      // The contract now also carries the extraction outcome, because serving
      // only `content` is what made every model say it could not read the file.
      expect(result).toEqual({
        id: 'file-1',
        filename: 'test.txt',
        mimeType: 'text/plain',
        content: Buffer.from('private tenant content').toString('base64'),
        extractedText: null,
        ingestionStatus: 'PENDING',
        extractionError: null,
      });
    });

    it("adds a processed video's probe facts, never its thumbnail, and can omit the bytes", async () => {
      filesRepo.findRowById.mockResolvedValue({
        ...mockFile,
        mimeType: 'video/mp4',
        filename: 'clip.mp4',
        ingestionStatus: 'COMPLETED',
        extractedText: 'Video "clip.mp4" — length 00:42.',
        extractionMetadata: {
          media: {
            durationMs: 42_000,
            width: 1280,
            height: 720,
            hasAudio: true,
            thumbnailBase64: 'dGh1bWI=',
            sizeBytes: 10,
            processedAt: '2026-09-25T00:00:00.000Z',
          },
        },
      });

      const result = await service.getFileContent('file-1', 'user-1', { includeContent: false });

      expect(result.content).toBeNull();
      expect(filesRepo.findStoredContent).not.toHaveBeenCalled();
      expect(result.media).toEqual({
        durationMs: 42_000,
        width: 1280,
        height: 720,
        hasAudio: true,
        failureReason: null,
      });
      expect(JSON.stringify(result)).not.toContain('dGh1bWI=');
    });

    it('hides an existing file from a different tenant', async () => {
      filesRepo.findRowById.mockResolvedValue(mockFile);

      await expect(service.getFileContent('file-1', 'other-user')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('rejects a missing requester identity', async () => {
      filesRepo.findRowById.mockResolvedValue(mockFile);

      await expect(service.getFileContent('file-1', '')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('deleteFile', () => {
    it('should delete file, chunks, and disk file', async () => {
      filesRepo.findById.mockResolvedValue(mockFileWithChunks);
      filesRepo.findChildrenForRemoval.mockResolvedValue([]);
      filesRepo.deleteIfPresent.mockResolvedValue(true);
      chunksRepo.deleteByFileId.mockResolvedValue(1);

      const result = await service.deleteFile('file-1', 'user-1');

      expect(result).toEqual(toOwnerFileView(mockFileWithChunks));
      expect(chunksRepo.deleteByFileId).toHaveBeenCalledWith('file-1');
      expect(filesRepo.deleteIfPresent).toHaveBeenCalledWith('file-1');
    });

    it('should throw EntityNotFoundException when not found', async () => {
      filesRepo.findById.mockResolvedValue(null);

      await expect(service.deleteFile('nonexistent', 'user-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('should throw BusinessException when user does not own file', async () => {
      filesRepo.findById.mockResolvedValue(mockFileWithChunks);

      await expect(service.deleteFile('file-1', 'other-user')).rejects.toThrow(BusinessException);
    });
  });

  describe('getChunks', () => {
    it('should return chunks for a file', async () => {
      filesRepo.findById.mockResolvedValue(mockFileWithChunks);
      chunksRepo.findByFileId.mockResolvedValue([mockChunk]);

      const result = await service.getChunks('file-1', 'user-1');

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(mockChunk);
    });

    it('should throw EntityNotFoundException when file not found', async () => {
      filesRepo.findById.mockResolvedValue(null);

      await expect(service.getChunks('nonexistent', 'user-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });
});
