import { type Mock, vi } from 'vitest';
import { FileProcessingManager } from '../managers/file-processing.manager';
import { type ZipExpansionManager } from '../managers/zip-expansion.manager';
import { type FilesRepository } from '../repositories/files.repository';
import { type FileChunksRepository } from '../repositories/file-chunks.repository';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { FileIngestionStatus } from '../../../generated/prisma';

vi.mock('../../../common/utilities', () => {
  const readFile = vi.fn().mockReturnValue(Buffer.from('default'));
  return {
    verifyAccessToken: vi.fn(),
    saveFile: vi.fn().mockReturnValue('/data/uploads/test-file.txt'),
    deleteFile: vi.fn(),
    readFile,
    // The extraction path reads without blocking; the tests keep driving `readFile`.
    readStoredFile: vi.fn(async (storagePath: string) => readFile(storagePath)),
  };
});

const { readFile } = (await vi.importMock('../../../common/utilities')) as {
  readFile: Mock;
};

const MOCK_TEXT_CONTENT = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.';
const MOCK_JSON_CONTENT = JSON.stringify({ key1: 'value1', key2: 'value2', key3: 'value3' });
const MOCK_CSV_CONTENT = 'name,age\nAlice,30\nBob,25\nCharlie,35';
const MOCK_MARKDOWN_CONTENT =
  '# Section 1\nContent 1\n## Section 2\nContent 2\n# Section 3\nContent 3';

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
  retentionExpiresAt: null,
  parentFileId: null,
  isExtracted: false,
  archivePath: null,
  extractionMetadata: null,
  purpose: 'LIBRARY' as const,
  provenance: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockFilesRepository = (): Partial<Record<keyof FilesRepository, Mock>> => ({
  updateIngestionStatus: vi.fn().mockResolvedValue(mockFile),
  saveExtractionResult: vi.fn().mockResolvedValue(mockFile),
});

const mockFileChunksRepository = (): Record<keyof FileChunksRepository, Mock> => ({
  createMany: vi.fn().mockResolvedValue(3),
  findByFileId: vi.fn(),
  deleteByFileId: vi.fn(),
});

const mockRabbitMQ = (): Partial<Record<keyof RabbitMQService, Mock>> => ({
  publish: vi.fn().mockResolvedValue(void 0),
});

const mockZipExpansion = (): Partial<Record<keyof ZipExpansionManager, Mock>> => ({
  expandArchive: vi.fn().mockResolvedValue(void 0),
});

describe('FileProcessingManager', () => {
  let manager: FileProcessingManager;
  let filesRepo: ReturnType<typeof mockFilesRepository>;
  let chunksRepo: ReturnType<typeof mockFileChunksRepository>;
  let rabbitMQ: ReturnType<typeof mockRabbitMQ>;
  let zipExpansion: ReturnType<typeof mockZipExpansion>;

  beforeEach(() => {
    filesRepo = mockFilesRepository();
    chunksRepo = mockFileChunksRepository();
    rabbitMQ = mockRabbitMQ();
    zipExpansion = mockZipExpansion();
    manager = new FileProcessingManager(
      filesRepo as unknown as FilesRepository,
      chunksRepo as unknown as FileChunksRepository,
      rabbitMQ as unknown as RabbitMQService,
      zipExpansion as unknown as ZipExpansionManager,
    );
  });

  describe('processFile', () => {
    it('should process text file into paragraph chunks', async () => {
      readFile.mockReturnValue(Buffer.from(MOCK_TEXT_CONTENT));

      await manager.processFile(mockFile);

      expect(filesRepo.updateIngestionStatus).toHaveBeenCalledWith(
        'file-1',
        FileIngestionStatus.PROCESSING,
      );
      expect(chunksRepo.createMany).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ fileId: 'file-1', chunkIndex: 0, content: 'First paragraph.' }),
          expect.objectContaining({
            fileId: 'file-1',
            chunkIndex: 1,
            content: 'Second paragraph.',
          }),
          expect.objectContaining({ fileId: 'file-1', chunkIndex: 2, content: 'Third paragraph.' }),
        ]),
      );
      // Status and text land in one write: a COMPLETED row with no text, or text
      // on a row still PROCESSING, is a state readers cannot interpret.
      expect(filesRepo.saveExtractionResult).toHaveBeenCalledWith(
        'file-1',
        expect.objectContaining({
          status: FileIngestionStatus.COMPLETED,
          extractedText: expect.stringContaining('First paragraph.'),
          extractionError: null,
        }),
      );
    });

    it('should process JSON file by splitting keys', async () => {
      readFile.mockReturnValue(Buffer.from(MOCK_JSON_CONTENT));
      const jsonFile = { ...mockFile, mimeType: 'application/json' };

      await manager.processFile(jsonFile);

      expect(chunksRepo.createMany).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ chunkIndex: 0 }),
          expect.objectContaining({ chunkIndex: 1 }),
          expect.objectContaining({ chunkIndex: 2 }),
        ]),
      );
    });

    it('should process CSV file by splitting rows', async () => {
      readFile.mockReturnValue(Buffer.from(MOCK_CSV_CONTENT));
      const csvFile = { ...mockFile, mimeType: 'text/csv' };

      await manager.processFile(csvFile);

      expect(chunksRepo.createMany).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ chunkIndex: 0 })]),
      );
    });

    it('should process markdown file by splitting sections', async () => {
      readFile.mockReturnValue(Buffer.from(MOCK_MARKDOWN_CONTENT));
      const mdFile = { ...mockFile, mimeType: 'text/markdown' };

      await manager.processFile(mdFile);

      expect(chunksRepo.createMany).toHaveBeenCalled();
      expect(filesRepo.saveExtractionResult).toHaveBeenCalledWith(
        'file-1',
        expect.objectContaining({ status: FileIngestionStatus.COMPLETED }),
      );
    });

    it('should never UTF-8 decode video bytes into file chunks', async () => {
      readFile.mockReturnValue(Buffer.from('secret-binary-payload'));
      const videoFile = {
        ...mockFile,
        filename: 'demo.mp4',
        mimeType: 'video/mp4',
      };

      await manager.processFile(videoFile);

      expect(chunksRepo.createMany).toHaveBeenCalledWith([
        {
          fileId: 'file-1',
          chunkIndex: 0,
          content: '[Video file: demo.mp4]',
        },
      ]);
      expect(chunksRepo.createMany).not.toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ content: 'secret-binary-payload' })]),
      );
    });

    it('should never UTF-8 decode audio bytes into file chunks', async () => {
      readFile.mockReturnValue(Buffer.from('secret-binary-payload'));
      const audioFile = {
        ...mockFile,
        filename: 'note.mp3',
        mimeType: 'audio/mpeg',
      };

      await manager.processFile(audioFile);

      expect(chunksRepo.createMany).toHaveBeenCalledWith([
        {
          fileId: 'file-1',
          chunkIndex: 0,
          content: '[Audio file: note.mp3]',
        },
      ]);
      // No transcript exists until the transcription batch lands, so the row
      // must not carry decoded bytes pretending to be text.
      expect(filesRepo.saveExtractionResult).toHaveBeenCalledWith(
        'file-1',
        expect.objectContaining({ extractedText: '[Audio file: note.mp3]' }),
      );
      expect(filesRepo.saveExtractionResult).not.toHaveBeenCalledWith(
        'file-1',
        expect.objectContaining({ extractedText: 'secret-binary-payload' }),
      );
    });

    it('should publish file.chunked event on success', async () => {
      readFile.mockReturnValue(Buffer.from(MOCK_TEXT_CONTENT));

      await manager.processFile(mockFile);

      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.FILE_CHUNKED,
        expect.objectContaining({
          fileId: 'file-1',
          chunkCount: expect.any(Number),
          status: FileIngestionStatus.COMPLETED,
        }),
      );
    });

    it('should set status to FAILED and publish file.failed on error', async () => {
      readFile.mockImplementation(() => {
        throw new Error('File not found');
      });

      await manager.processFile(mockFile);

      // The REASON is stored, not just the status — chat-service reads it so the
      // user hears "File not found" instead of a generic "not extractable".
      expect(filesRepo.saveExtractionResult).toHaveBeenCalledWith(
        'file-1',
        expect.objectContaining({
          status: FileIngestionStatus.FAILED,
          extractedText: null,
          extractionError: 'File not found',
        }),
      );
      expect(rabbitMQ.publish).toHaveBeenCalledWith(
        EventPattern.FILE_FAILED,
        expect.objectContaining({
          fileId: 'file-1',
          userId: 'user-1',
          filename: 'test.txt',
          errorMessage: 'File not found',
          failureStage: 'EXTRACTION',
        }),
      );
    });
  });

  describe('updateIngestionStatus', () => {
    it('should update ingestion status', async () => {
      await manager.updateIngestionStatus('file-1', FileIngestionStatus.COMPLETED);

      expect(filesRepo.updateIngestionStatus).toHaveBeenCalledWith(
        'file-1',
        FileIngestionStatus.COMPLETED,
      );
    });
  });
});
