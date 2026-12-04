import { toOwnerFileView } from '../../utilities/owner-file-view.utility';
import { type Mock, vi } from 'vitest';
// The defect this file exists to prevent from returning:
//
// FileProcessingManager was complete and correct, and nothing on the upload path
// ever called it. Every attachment reached the models as base64, and every model
// replied that it could not read the file. These tests assert the wiring, the
// truthfulness of the served payload, and the lazy repair of rows that predate
// the pipeline.

import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { FilesService } from '../files.service';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';
import { type FileSecurityManager } from '../../managers/file-security.manager';
import { type FileProcessingContract } from '../../types/zip-expansion.types';
import { type File } from '../../../../generated/prisma';
import { TranscriptionCreditRefusalCode } from '../../../../common/enums';
import {
  TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE,
  TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
} from '../../constants/transcription-payg.constants';

vi.mock('../../../../common/utilities', () => {
  const saveFile = vi.fn().mockReturnValue('/data/files/stored');
  return {
    verifyAccessToken: vi.fn(),
    saveFile,
    writeStoredFile: vi.fn(async (name: string, content: Buffer) => saveFile(name, content)),
    deleteFile: vi.fn(),
    readFile: vi.fn().mockReturnValue(Buffer.from('bytes')),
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

const PDF_MIME = 'application/pdf';
const USER_ID = 'user-1';

const buildFile = (overrides: Partial<File> = {}): File =>
  ({
    id: 'file-1',
    userId: USER_ID,
    filename: 'resume.pdf',
    mimeType: PDF_MIME,
    sizeBytes: 2035,
    storagePath: '/data/files/resume.pdf',
    content: 'JVBERi0xLjM=',
    extractedText: null,
    extractionError: null,
    ingestionStatus: 'PENDING',
    retentionExpiresAt: null,
    parentFileId: null,
    isExtracted: false,
    extractionMetadata: null,
    createdAt: new Date('2026-09-12T00:00:00Z'),
    updatedAt: new Date('2026-09-12T00:00:00Z'),
    ...overrides,
  }) as unknown as File;

describe('FilesService extraction wiring', () => {
  let service: FilesService;
  let filesRepo: Record<string, Mock>;
  let processing: FileProcessingContract;

  beforeEach(() => {
    vi.clearAllMocks();
    filesRepo = {
      create: vi.fn().mockResolvedValue(buildFile()),
      findById: vi.fn(),
      findRowById: vi.fn(),
      findStoredContent: vi.fn().mockResolvedValue(null),
      findPlaceholderIds: vi.fn().mockResolvedValue(new Set<string>()),
      findAll: vi.fn(),
      updateIngestionStatus: vi.fn(),
      saveExtractionResult: vi.fn(),
      countAll: vi.fn(),
      findExpiredBefore: vi.fn(),
      findStaleProcessingBefore: vi.fn(),
      markForRemoval: vi.fn(),
      findChildrenForRemoval: vi.fn(),
      deleteIfPresent: vi.fn(),
      isLiveRow: vi.fn(),
      createExtractedChild: vi.fn(),
      recordExtractionMetadata: vi.fn(),
      countChildrenByParent: vi.fn().mockResolvedValue(new Map()),
    };
    processing = {
      processFile: vi.fn().mockResolvedValue(void 0),
      requestVideoProcessing: vi.fn().mockResolvedValue(void 0),
      updateIngestionStatus: vi.fn().mockResolvedValue(void 0),
    };
    const security = {
      runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
      getSanitizedFilename: vi.fn().mockImplementation((name: string) => name),
    };
    service = new FilesService(
      filesRepo as unknown as FilesRepository,
      {
        createMany: vi.fn(),
        findByFileId: vi.fn(),
        deleteByFileId: vi.fn(),
      } as unknown as FileChunksRepository,
      { publish: vi.fn().mockResolvedValue(void 0) } as unknown as RabbitMQService,
      security as unknown as FileSecurityManager,
      {
        init: vi.fn(),
        receiveChunk: vi.fn(),
        getStatus: vi.fn(),
        reassemble: vi.fn(),
        declaredSizeBytes: vi.fn().mockReturnValue(1),
        cleanup: vi.fn(),
      } as never,
      processing,
      {} as never,
    );
  });

  describe('uploadFile', () => {
    it('starts extraction for the uploaded file', async () => {
      await service.uploadFile(USER_ID, {
        filename: 'resume.pdf',
        mimeType: PDF_MIME,
        sizeBytes: 5,
        content: Buffer.from('bytes').toString('base64'),
      });

      expect(processing.processFile).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'file-1' }),
      );
    });

    it('returns without waiting for extraction to finish', async () => {
      let release = (): void => {};
      (processing.processFile as Mock).mockReturnValue(
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );

      await expect(
        service.uploadFile(USER_ID, {
          filename: 'resume.pdf',
          mimeType: PDF_MIME,
          sizeBytes: 5,
          content: Buffer.from('bytes').toString('base64'),
        }),
      ).resolves.toBeDefined();

      release();
    });

    it('does not reject the upload when extraction throws', async () => {
      (processing.processFile as Mock).mockRejectedValue(new Error('tesseract exploded'));

      await expect(
        service.uploadFile(USER_ID, {
          filename: 'resume.pdf',
          mimeType: PDF_MIME,
          sizeBytes: 5,
          content: Buffer.from('bytes').toString('base64'),
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('createInternalFile', () => {
    it('starts extraction for a service-to-service upload too', async () => {
      await service.createInternalFile({
        userId: USER_ID,
        filename: 'resume.pdf',
        mimeType: PDF_MIME,
        contentBase64: Buffer.from('bytes').toString('base64'),
      });

      expect(processing.processFile).toHaveBeenCalled();
    });
  });

  describe('getFileContent', () => {
    it('serves the extracted text alongside the original bytes', async () => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ ingestionStatus: 'COMPLETED', extractedText: 'Ihab Khaled — Senior Engineer' }),
      );
      filesRepo['findStoredContent']?.mockResolvedValue('JVBERi0xLjM=');

      const result = await service.getFileContent('file-1', USER_ID);

      expect(result.extractedText).toBe('Ihab Khaled — Senior Engineer');
      expect(result.content).toBe('JVBERi0xLjM=');
    });

    it('reports the failure reason so the caller can say what went wrong', async () => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ ingestionStatus: 'FAILED', extractionError: 'PDF is password protected' }),
      );

      const result = await service.getFileContent('file-1', USER_ID);

      expect(result.ingestionStatus).toBe('FAILED');
      expect(result.extractionError).toBe('PDF is password protected');
    });

    it('refuses to serve a file owned by another user', async () => {
      filesRepo['findRowById']?.mockResolvedValue(buildFile({ userId: 'someone-else' }));

      await expect(service.getFileContent('file-1', USER_ID)).rejects.toThrow();
    });
  });

  // Rows uploaded before the pipeline was wired sit at COMPLETED with no text,
  // because the old schema default lied. They are repaired one at a time on use
  // rather than by a migration, which would have left the whole table PENDING
  // forever and kept the file-list poller running against a 4.2 MB endpoint.
  describe('legacy rows', () => {
    it('re-extracts a document row that claims COMPLETED but holds no text', async () => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ ingestionStatus: 'COMPLETED', extractedText: null }),
      );

      const result = await service.getFileContent('file-1', USER_ID);

      expect(processing.processFile).toHaveBeenCalled();
      expect(result.ingestionStatus).toBe('PROCESSING');
    });

    it('leaves a text file alone, because its bytes were always readable', async () => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ mimeType: 'text/plain', ingestionStatus: 'COMPLETED', extractedText: null }),
      );

      const result = await service.getFileContent('file-1', USER_ID);

      expect(processing.processFile).not.toHaveBeenCalled();
      expect(result.ingestionStatus).toBe('COMPLETED');
    });

    it('does not re-extract a row that already has text', async () => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ ingestionStatus: 'COMPLETED', extractedText: 'already done' }),
      );

      await service.getFileContent('file-1', USER_ID);

      expect(processing.processFile).not.toHaveBeenCalled();
    });

    it('does not re-extract a row that is still in flight', async () => {
      filesRepo['findRowById']?.mockResolvedValue(buildFile({ ingestionStatus: 'PROCESSING' }));

      await service.getFileContent('file-1', USER_ID);

      expect(processing.processFile).not.toHaveBeenCalled();
    });

    it('does not retry a row that already failed', async () => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ ingestionStatus: 'FAILED', extractionError: 'corrupt' }),
      );

      await service.getFileContent('file-1', USER_ID);

      expect(processing.processFile).not.toHaveBeenCalled();
    });
  });

  describe('getIngestionState', () => {
    it('reports the text length without shipping the text', async () => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ ingestionStatus: 'COMPLETED', extractedText: 'abcdef' }),
      );

      const state = await service.getIngestionState('file-1', USER_ID);

      expect(state.extractedTextLength).toBe(6);
      expect(Object.keys(state)).not.toContain('extractedText');
    });

    // A recording linked from chat is paid by the user: the caller must be able to say why it has no words.
    it.each([
      [
        'an audio upload without credit',
        { extractionError: TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE },
        TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT,
      ],
      [
        'a video whose audio had no credit',
        {
          mimeType: 'video/mp4',
          extractionMetadata: { media: { audioReason: TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE } },
        },
        TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT,
      ],
      [
        'a credit check that could not run',
        { extractionError: TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE },
        TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE,
      ],
      ['any other failure', { extractionError: 'The recording could not be read.' }, undefined],
    ])('names the credit refusal of %s', async (_name, row, expected) => {
      filesRepo['findRowById']?.mockResolvedValue(
        buildFile({ ingestionStatus: 'COMPLETED', extractedText: 'x', ...row } as Partial<File>),
      );

      const state = await service.getIngestionState('file-1', USER_ID);

      expect(state.creditRefusal).toBe(expected);
    });

    it('refuses a file owned by another user', async () => {
      filesRepo['findRowById']?.mockResolvedValue(buildFile({ userId: 'someone-else' }));

      await expect(service.getIngestionState('file-1', USER_ID)).rejects.toThrow();
    });

    // The defect this block exists to prevent from returning:
    //
    // TranscriptionManager writes FileIngestionStatus.COMPLETED the instant an
    // audio upload lands, with extractedText set to the "[Audio file: …]"
    // placeholder — the real transcript arrives later, out of band. Reporting
    // that COMPLETED verbatim told chat-service's bounded wait the text was
    // final, so it stopped waiting immediately and the model was handed the
    // literal placeholder string as if it were the transcript — the live bug
    // report: a voice note that reached the model as nothing.
    // Multimodal batch 7 — rule 42 item 12's mechanism, extended to video.
    describe('a video row still carrying its placeholder', () => {
      const videoRow = (overrides: Partial<File> = {}): File =>
        buildFile({
          mimeType: 'video/mp4',
          ingestionStatus: 'COMPLETED',
          extractedText: '[Video file: clip.mp4]',
          extractionError: null,
          updatedAt: new Date(),
          ...overrides,
        });

      it('reports PROCESSING until the timestamped document lands', async () => {
        filesRepo['findRowById']?.mockResolvedValue(videoRow());
        const state = await service.getIngestionState('file-1', USER_ID);
        expect(state.ingestionStatus).toBe('PROCESSING');
        expect(processing.requestVideoProcessing).not.toHaveBeenCalled();
      });

      it('reports FAILED once queuing it has failed', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          videoRow({ extractionError: 'Video processing could not be queued: channel closed' }),
        );
        const state = await service.getIngestionState('file-1', USER_ID);
        expect(state.ingestionStatus).toBe('FAILED');
      });

      it('reports COMPLETED once the document has landed', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          videoRow({
            extractedText: 'Video "clip.mp4" — length 00:12, 1280×720.\nNo audio track.',
          }),
        );
        const state = await service.getIngestionState('file-1', USER_ID);
        expect(state.ingestionStatus).toBe('COMPLETED');
      });

      it('re-queues a placeholder that has gone stale (legacy row / lost job) — on use, not in bulk', async () => {
        const stale = videoRow({ updatedAt: new Date(Date.now() - 11 * 60 * 1000) });
        filesRepo['findRowById']?.mockResolvedValue(stale);
        const state = await service.getIngestionState('file-1', USER_ID);
        expect(state.ingestionStatus).toBe('PROCESSING');
        expect(processing.requestVideoProcessing).toHaveBeenCalledWith(stale);
      });

      it('never re-queues a CANCELLED video, however stale, and reports it FAILED', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          videoRow({
            ingestionStatus: 'FAILED',
            extractedText: null,
            extractionError: 'Processing was cancelled.',
            updatedAt: new Date(Date.now() - 60 * 60 * 1000),
          }),
        );
        const state = await service.getIngestionState('file-1', USER_ID);
        expect(state.ingestionStatus).toBe('FAILED');
        expect(state.extractionError).toBe('Processing was cancelled.');
        expect(processing.requestVideoProcessing).not.toHaveBeenCalled();
      });

      it('does not re-queue a video whose processing already FAILED', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          videoRow({ ingestionStatus: 'FAILED', extractedText: null, updatedAt: new Date(0) }),
        );
        await service.getIngestionState('file-1', USER_ID);
        expect(processing.requestVideoProcessing).not.toHaveBeenCalled();
      });
    });

    describe('an audio row still carrying the transcription placeholder', () => {
      it('reports PROCESSING instead of the persisted COMPLETED, so chat-service keeps waiting', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          buildFile({
            mimeType: 'audio/mpeg',
            ingestionStatus: 'COMPLETED',
            extractedText: '[Audio file: memo.mp3]',
            extractionError: null,
          }),
        );

        const state = await service.getIngestionState('file-1', USER_ID);

        expect(state.ingestionStatus).toBe('PROCESSING');
      });

      it('reports FAILED, not PROCESSING, once transcription has actually failed', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          buildFile({
            mimeType: 'audio/mpeg',
            ingestionStatus: 'COMPLETED',
            extractedText: '[Audio file: memo.mp3]',
            extractionError: 'Audio transcription failed: provider timed out',
          }),
        );

        const state = await service.getIngestionState('file-1', USER_ID);

        expect(state.ingestionStatus).toBe('FAILED');
      });

      it('reports COMPLETED, unchanged, once a real transcript has landed', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          buildFile({
            mimeType: 'audio/mpeg',
            ingestionStatus: 'COMPLETED',
            extractedText: 'I need this by Friday, thanks.',
            extractionError: null,
          }),
        );

        const state = await service.getIngestionState('file-1', USER_ID);

        expect(state.ingestionStatus).toBe('COMPLETED');
      });

      it('never touches the persisted row, only what is reported', async () => {
        const file = buildFile({
          mimeType: 'audio/mpeg',
          ingestionStatus: 'COMPLETED',
          extractedText: '[Audio file: memo.mp3]',
          extractionError: null,
        });
        filesRepo['findRowById']?.mockResolvedValue(file);

        await service.getIngestionState('file-1', USER_ID);

        expect(filesRepo['saveExtractionResult']).not.toHaveBeenCalled();
        expect(filesRepo['updateIngestionStatus']).not.toHaveBeenCalled();
      });

      it('leaves a non-audio COMPLETED row alone', async () => {
        filesRepo['findRowById']?.mockResolvedValue(
          buildFile({ mimeType: PDF_MIME, ingestionStatus: 'COMPLETED', extractedText: 'body' }),
        );

        const state = await service.getIngestionState('file-1', USER_ID);

        expect(state.ingestionStatus).toBe('COMPLETED');
      });
    });
  });
  // Found live 2026-09-25 (docs/16-quality-engineering/evidence/2026-09-25-multimodal,
  // defect 2): the internal readiness check reported PROCESSING for a video
  // still carrying its placeholder, but the OWNER-facing list and detail
  // returned the persisted COMPLETED — so the composer chip read "Ready"
  // while the job was still running. Both now report the same effective status.
  describe('owner-facing list and detail report the effective status (rule 42 items 12/15)', () => {
    const LIST_QUERY = { page: 1, limit: 20 };
    const placeholderVideo = (overrides: Partial<File> = {}): File =>
      buildFile({
        mimeType: 'video/mp4',
        filename: 'qa-clip.mp4',
        ingestionStatus: 'COMPLETED',
        extractedText: '[Video file: qa-clip.mp4]',
        extractionError: null,
        updatedAt: new Date(),
        ...overrides,
      });
    const placeholderAudio = (overrides: Partial<File> = {}): File =>
      buildFile({
        mimeType: 'audio/mpeg',
        filename: 'memo.mp3',
        ingestionStatus: 'COMPLETED',
        extractedText: '[Audio file: memo.mp3]',
        extractionError: null,
        updatedAt: new Date(),
        ...overrides,
      });
    // The list and the detail read no text: the database answers which rows still carry a marker.
    const serveWithoutText = (row: File): void => {
      const waiting = /^\[(?:Video|Audio) file: /.test(row.extractedText ?? '');
      filesRepo['findById']?.mockResolvedValue(toOwnerFileView(row));
      filesRepo['findRowById']?.mockResolvedValue(row);
      filesRepo['findPlaceholderIds']?.mockResolvedValue(new Set(waiting ? [row.id] : []));
    };
    const listOne = async (row: File) => {
      serveWithoutText(row);
      filesRepo['findAll']?.mockResolvedValue([toOwnerFileView(row)]);
      filesRepo['countAll']?.mockResolvedValue(1);
      const page = await service.getFiles(USER_ID, LIST_QUERY);
      return page.data[0];
    };

    it.each([
      ['video', placeholderVideo],
      ['audio', placeholderAudio],
    ])('a %s placeholder is PROCESSING in the list and in the detail', async (_kind, make) => {
      const row = make();
      expect((await listOne(row))?.ingestionStatus).toBe('PROCESSING');

      serveWithoutText(row);
      expect((await service.getFile('file-1', USER_ID)).ingestionStatus).toBe('PROCESSING');
    });

    it.each([
      ['video', placeholderVideo, 'Video processing could not be queued: channel closed'],
      ['audio', placeholderAudio, 'Audio transcription failed: provider timed out'],
    ])('a failed %s is FAILED with its reason', async (_kind, make, reason) => {
      const row = make({ extractionError: reason });
      const listed = await listOne(row);
      expect(listed?.ingestionStatus).toBe('FAILED');
      expect(listed?.extractionError).toBe(reason);

      serveWithoutText(row);
      const detail = await service.getFile('file-1', USER_ID);
      expect(detail.ingestionStatus).toBe('FAILED');
      expect(detail.extractionError).toBe(reason);
    });

    it('a finished video is COMPLETED in both', async () => {
      const row = placeholderVideo({
        extractedText: 'Video "qa-clip.mp4" — length 00:04, 160×120.\n[00:00–00:04] tone',
      });
      expect((await listOne(row))?.ingestionStatus).toBe('COMPLETED');
      serveWithoutText(row);
      expect((await service.getFile('file-1', USER_ID)).ingestionStatus).toBe('COMPLETED');
    });

    it('agrees with getIngestionState for the same row, and never writes the row', async () => {
      const row = placeholderVideo();
      serveWithoutText(row);
      const internal = await service.getIngestionState('file-1', USER_ID);
      const detail = await service.getFile('file-1', USER_ID);

      expect(detail.ingestionStatus).toBe(internal.ingestionStatus);
      expect(row.ingestionStatus).toBe('COMPLETED');
      expect(filesRepo['updateIngestionStatus']).not.toHaveBeenCalled();
      expect(filesRepo['saveExtractionResult']).not.toHaveBeenCalled();
    });

    it('stops claiming PROCESSING for a placeholder untouched past the ceiling, so the list poll ends', async () => {
      const row = placeholderAudio({ updatedAt: new Date(Date.now() - 31 * 60 * 1000) });
      expect((await listOne(row))?.ingestionStatus).toBe('COMPLETED');
    });
  });

  // Production 2026-11-29: the file list answered 41-113 MB per request (every file's bytes), the
  // phone gave up after 30 s and showed "Could not load your files".
  describe('owner responses never carry the file or its text', () => {
    const heavy = (): File =>
      buildFile({
        content: 'QUJD'.repeat(1000),
        extractedText: 'every word of the file',
        ingestionStatus: 'COMPLETED',
      });
    const expectMetadataOnly = (shown: unknown): void => {
      expect(shown).not.toHaveProperty('content');
      expect(shown).not.toHaveProperty('extractedText');
      expect(shown).toMatchObject({ id: 'file-1', filename: heavy().filename });
    };

    it('in the list', async () => {
      filesRepo['findAll']?.mockResolvedValue([heavy()]);
      filesRepo['countAll']?.mockResolvedValue(1);
      const page = await service.getFiles(USER_ID, { page: 1, limit: 20 });
      expectMetadataOnly(page.data[0]);
    });

    it('for one file, read without its bytes or its chunks', async () => {
      filesRepo['findById']?.mockResolvedValue(heavy());
      expectMetadataOnly(await service.getFile('file-1', USER_ID));
      // The chat shows a name from this call: neither the bytes nor the text pieces are read.
      expect(filesRepo['findById']).toHaveBeenCalledWith('file-1', { metadataOnly: true });
    });

    it('in the upload answer, while the row is still stored with its bytes', async () => {
      filesRepo['create']?.mockResolvedValue(heavy());
      const shown = await service.uploadFile(USER_ID, {
        filename: 'a.pdf',
        mimeType: PDF_MIME,
        sizeBytes: 5,
        content: Buffer.from('bytes').toString('base64'),
      });
      expectMetadataOnly(shown);
      expect(filesRepo['create']?.mock.calls[0]?.[0]).toHaveProperty('content');
    });
  });
});
