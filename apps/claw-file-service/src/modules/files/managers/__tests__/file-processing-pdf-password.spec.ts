// A password-protected PDF uploaded through the normal path (chunked upload, then ingestion) ended FAILED with
// pdf.js's own sentence, "No password given", while POST /files/extract-text already answered 422
// PDF_PASSWORD_PROTECTED. The frontend maps `extractionError` by a code prefix, so ingestion now stores
// `PDF_PASSWORD_PROTECTED: <fixed sentence>`. The REAL parser runs here on small locked PDFs (RC4 and AES-256);
// the password is never known to the test, the dictionaries just declare a handler no empty password opens.

import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { FileProcessingManager } from '../file-processing.manager';
import { type ZipExpansionManager } from '../zip-expansion.manager';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';
import { readStoredFile } from '../../../../common/utilities';

vi.mock('../../../../common/utilities', () => ({
  readFile: vi.fn(),
  readStoredFile: vi.fn(),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      OCR_ENABLED: false,
      SCANNED_PDF_CHAR_THRESHOLD: 100,
      OCR_LANGUAGE: 'eng',
      OCR_TIMEOUT_MS: 30_000,
      OCR_CONFIDENCE_MIN: 0.5,
      OCR_WORKER_THREADS: 2,
    })),
  },
}));

const file = {
  id: 'pdf-locked',
  userId: 'user-1',
  filename: 'secret-name-should-not-leak.pdf',
  mimeType: 'application/pdf',
  storagePath: '/data/uploads/locked.pdf',
  sizeBytes: 600,
} as File;

const hex = (byte: string, count: number): string => byte.repeat(count);

const RC4_HANDLER = `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${hex('11', 32)}> /U <${hex('22', 32)}> >>`;
const AES256_HANDLER =
  `<< /Filter /Standard /V 5 /R 6 /Length 256 /P -4 /EncryptMetadata true` +
  ` /CF << /StdCF << /AuthEvent /DocOpen /CFM /AESV3 /Length 32 >> >> /StmF /StdCF /StrF /StdCF` +
  ` /O <${hex('11', 48)}> /U <${hex('22', 48)}> /OE <${hex('33', 32)}> /UE <${hex('44', 32)}>` +
  ` /Perms <${hex('55', 16)}> >>`;

/** A one-page PDF; with a handler it declares a standard security handler that needs a password. */
const pdf = (handler?: string): Buffer => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
    ...(handler === undefined ? [] : [handler]),
  ];
  let body = '%PDF-1.7\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xrefAt = body.length;
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  const id = hex('66', 16);
  const security = handler === undefined ? '' : ` /Encrypt 4 0 R /ID [<${id}> <${id}>]`;
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R${security} >>\n`;
  body += `startxref\n${String(xrefAt)}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
};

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
  return { manager, filesRepository, chunks };
};

const saved = (h: ReturnType<typeof harness>): { extractionError: string | null; status: string } =>
  (h.filesRepository.saveExtractionResult as Mock).mock.calls.at(-1)?.[1] as {
    extractionError: string | null;
    status: string;
  };

describe('FileProcessingManager: a password-protected PDF', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads the same document when it has no password (control)', async () => {
    (readStoredFile as Mock).mockResolvedValue(pdf());
    const h = harness();

    await h.manager.processFile(file);

    expect(saved(h).status).toBe(FileIngestionStatus.COMPLETED);
  });

  it.each([
    ['RC4', RC4_HANDLER],
    ['AES-256', AES256_HANDLER],
  ])(
    'ends a %s locked PDF FAILED with PDF_PASSWORD_PROTECTED and no library text',
    async (_n, handler) => {
      (readStoredFile as Mock).mockResolvedValue(pdf(handler));
      const h = harness();

      await h.manager.processFile(file);

      const result = saved(h);
      expect(result.status).toBe(FileIngestionStatus.FAILED);
      expect(result.extractionError).toBe(
        'PDF_PASSWORD_PROTECTED: The PDF is password protected, so its text cannot be read.',
      );
      expect(result.extractionError).not.toMatch(/no password given|secret-name/iu);
      expect(h.chunks.createMany).not.toHaveBeenCalled();
    },
  );
});
