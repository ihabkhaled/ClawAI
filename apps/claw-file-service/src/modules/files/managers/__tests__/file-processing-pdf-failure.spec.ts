// 2026-12-03 (wave 7, D3). A PDF whose bytes are empty, or whose extracted text carries a NUL character, used to end
// in a raw database or library sentence. PostgreSQL refuses 0x00 in text (22021, "invalid byte sequence for encoding
// UTF8: 0x00"; Prisma P2039), so the chunk write failed and the row said that, in Prisma's words, to the model and the
// owner. Now: NUL is removed before any write, an empty PDF ends FAILED with a coded reason, and a database refusal on
// a PDF ends FAILED with a coded reason and leaves no chunk rows behind. Other file types keep their behaviour.

import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { FileProcessingManager } from '../file-processing.manager';
import { type ZipExpansionManager } from '../zip-expansion.manager';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';
import {
  extractTextFromPdf,
  renderPdfPages,
} from '../../../../common/utilities/pdf-parser.utility';
import { extractTextFromImage } from '../../../../common/utilities/ocr-parser.utility';
import { readStoredFile } from '../../../../common/utilities';

vi.mock('../../../../common/utilities', () => ({
  readFile: vi.fn(),
  readStoredFile: vi.fn(),
}));
vi.mock('../../../../common/utilities/pdf-parser.utility', () => ({
  extractTextFromPdf: vi.fn(),
  renderPdfPages: vi.fn(),
}));
vi.mock('../../../../common/utilities/ocr-parser.utility', () => ({
  extractTextFromImage: vi.fn(),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      OCR_ENABLED: true,
      SCANNED_PDF_CHAR_THRESHOLD: 100,
      OCR_LANGUAGE: 'eng',
      OCR_TIMEOUT_MS: 30_000,
      OCR_CONFIDENCE_MIN: 0.5,
      OCR_WORKER_THREADS: 2,
    })),
  },
}));

const pdf = {
  id: 'pdf-1',
  userId: 'user-1',
  filename: 'report.pdf',
  mimeType: 'application/pdf',
  storagePath: '/data/uploads/report.pdf',
  sizeBytes: 0,
} as File;
const textFile = { ...pdf, id: 'txt-1', filename: 'a.txt', mimeType: 'text/plain' } as File;

const NUL = String.fromCharCode(0);
const PRISMA_NUL_MESSAGE =
  'Invalid `prisma.fileChunk.createMany()` invocation: Database error. Code: `22021`. Message: `invalid byte sequence for encoding "UTF8": 0x00`';

const harness = () => {
  const filesRepository = {
    updateIngestionStatus: vi.fn().mockResolvedValue(undefined),
    saveExtractionResult: vi.fn().mockResolvedValue(undefined),
  };
  const chunks = {
    createMany: vi.fn().mockResolvedValue(1),
    deleteByFileId: vi.fn().mockResolvedValue(0),
  };
  const rabbit = { publish: vi.fn().mockResolvedValue(undefined) };
  const manager = new FileProcessingManager(
    filesRepository as unknown as FilesRepository,
    chunks as unknown as FileChunksRepository,
    rabbit as unknown as RabbitMQService,
    {} as unknown as ZipExpansionManager,
  );
  return { manager, filesRepository, chunks, rabbit };
};

const saved = (h: { filesRepository: { saveExtractionResult: unknown } }): unknown =>
  (h.filesRepository.saveExtractionResult as Mock).mock.calls.at(-1)?.[1];

const prismaRefusal = (message: string): Error => {
  const error = new Error(message);
  error.name = 'PrismaClientKnownRequestError';
  return error;
};

describe('FileProcessingManager: a PDF that cannot be stored', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (readStoredFile as Mock).mockResolvedValue(Buffer.from('%PDF-1.7'));
  });

  it('removes NUL characters from the extracted text before any write', async () => {
    const h = harness();
    (extractTextFromPdf as Mock).mockResolvedValue({
      text: `Invoice${NUL} total${NUL}\n\nsecond${NUL} paragraph is long enough to be kept as real text for the model`,
      isScanned: false,
      pages: [],
      totalPages: 1,
    });

    await h.manager.processFile(pdf);

    const written = (h.chunks.createMany as Mock).mock.calls[0]?.[0] as { content: string }[];
    expect(written.map((chunk) => chunk.content).join('')).not.toContain(NUL);
    expect(JSON.stringify(saved(h))).not.toContain('\\u0000');
    expect(saved(h)).toMatchObject({
      extractedText: expect.stringContaining('Invoice total'),
      extractionError: null,
      status: FileIngestionStatus.COMPLETED,
    });
  });

  it('removes NUL characters from a scanned PDF read by OCR', async () => {
    const h = harness();
    (extractTextFromPdf as Mock).mockResolvedValue({
      text: '',
      isScanned: true,
      pages: [],
      totalPages: 1,
    });
    (renderPdfPages as Mock).mockResolvedValue([Buffer.from('p1')]);
    (extractTextFromImage as Mock).mockResolvedValue({
      text: `Total${NUL} 1275`,
      confidence: 0.9,
      durationMs: 1,
    });

    await h.manager.processFile(pdf);

    expect(saved(h)).toMatchObject({
      extractedText: '-- Page 1 --\nTotal 1275',
      status: FileIngestionStatus.COMPLETED,
    });
  });

  it('ends a zero-byte PDF FAILED with a coded reason, writes no chunk and never parses it', async () => {
    const h = harness();
    (readStoredFile as Mock).mockResolvedValue(Buffer.alloc(0));

    await expect(h.manager.processFile(pdf)).resolves.toBeUndefined();

    expect(extractTextFromPdf).not.toHaveBeenCalled();
    expect(h.chunks.createMany).not.toHaveBeenCalled();
    expect(saved(h)).toEqual({
      extractedText: null,
      extractionError: expect.stringMatching(/^PDF_EMPTY: /u),
      status: FileIngestionStatus.FAILED,
    });
  });

  it('turns a database refusal on a PDF into a coded reason and removes its chunks', async () => {
    const h = harness();
    (extractTextFromPdf as Mock).mockResolvedValue({
      text: 'A readable paragraph of text.',
      isScanned: false,
      pages: [],
      totalPages: 1,
    });
    h.chunks.createMany.mockRejectedValue(prismaRefusal(PRISMA_NUL_MESSAGE));

    await expect(h.manager.processFile(pdf)).resolves.toBeUndefined();

    const result = saved(h) as { extractionError: string; status: string };
    expect(result.status).toBe(FileIngestionStatus.FAILED);
    expect(result.extractionError).toMatch(/^PDF_TEXT_NOT_STORED: /u);
    expect(result.extractionError).not.toMatch(/prisma|invalid byte sequence|22021/iu);
    expect(h.chunks.deleteByFileId).toHaveBeenCalledWith('pdf-1');
  });

  it('leaves no chunk rows when the text write fails after the chunks were written', async () => {
    const h = harness();
    (extractTextFromPdf as Mock).mockResolvedValue({
      text: 'A readable paragraph of text.',
      isScanned: false,
      pages: [],
      totalPages: 1,
    });
    h.filesRepository.saveExtractionResult
      .mockRejectedValueOnce(prismaRefusal('Invalid `prisma.file.update()` invocation'))
      .mockResolvedValue(undefined);

    await h.manager.processFile(pdf);

    expect(h.chunks.deleteByFileId).toHaveBeenCalledWith('pdf-1');
    expect(saved(h)).toMatchObject({
      extractionError: expect.stringMatching(/^PDF_TEXT_NOT_STORED: /u),
      status: FileIngestionStatus.FAILED,
    });
  });

  it('keeps the old behaviour for every other file type', async () => {
    const h = harness();
    (readStoredFile as Mock).mockResolvedValue(Buffer.from('hello'));
    h.chunks.createMany.mockRejectedValue(prismaRefusal(PRISMA_NUL_MESSAGE));

    await h.manager.processFile(textFile);

    expect(saved(h)).toEqual({
      extractedText: null,
      extractionError: PRISMA_NUL_MESSAGE,
      status: FileIngestionStatus.FAILED,
    });
    expect(h.chunks.deleteByFileId).not.toHaveBeenCalled();
  });

  it('keeps the library sentence for a PDF that is not empty but cannot be read', async () => {
    const h = harness();
    (extractTextFromPdf as Mock).mockRejectedValue(new Error('Invalid PDF structure.'));

    await h.manager.processFile(pdf);

    expect(saved(h)).toMatchObject({
      extractionError: 'Invalid PDF structure.',
      status: FileIngestionStatus.FAILED,
    });
  });
});
