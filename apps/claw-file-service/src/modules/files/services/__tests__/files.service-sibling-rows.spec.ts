// A row is created PENDING by default, and only an extraction job ever moves it. `store-image` and
// the published share copy start no job, so their rows stayed PENDING for ever (production
// 2026-12-03: 14 and 7 rows): chat said "still being read" and the file list never stopped polling.

import { type Mock, vi } from 'vitest';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';
import { FilesService } from '../files.service';

vi.mock('../../../../common/utilities', () => ({
  verifyAccessToken: vi.fn(),
  writeStoredFile: vi.fn().mockResolvedValue('/data/uploads/generated.png'),
  saveFile: vi.fn().mockReturnValue('/data/uploads/share-copy.png'),
  readFile: vi.fn().mockReturnValue(Buffer.from('png bytes')),
  deleteFile: vi.fn(),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_RETENTION_DAYS: 30 })) },
}));

const OWNER = 'user-1';
const PNG_BASE64 = Buffer.from('\u0089PNG\r\n\u001a\nbytes', 'latin1').toString('base64');

describe('FilesService rows that no extraction job follows', () => {
  let create: Mock;
  let processFile: Mock;
  let service: FilesService;
  let source: Record<string, unknown>;

  beforeEach(() => {
    create = vi.fn().mockResolvedValue({ id: 'file-1' } as File);
    processFile = vi.fn().mockResolvedValue(undefined);
    source = {
      id: 'source',
      userId: 'user-1',
      filename: 'chart.png',
      mimeType: 'image/png',
      sizeBytes: 9,
      storagePath: '/data/uploads/chart.png',
      content: PNG_BASE64,
    };
    const findById = vi.fn(async () => source);
    service = new FilesService(
      { create, findById } as never,
      {} as never,
      { publish: vi.fn(), publishConfirmed: vi.fn() } as never,
      {
        runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
        getSanitizedFilename: vi.fn((name: string) => name),
      } as never,
      {} as never,
      { processFile, requestVideoProcessing: vi.fn(), updateIngestionStatus: vi.fn() },
      {} as never,
    );
  });

  it('stores a generated image COMPLETED, to be read on first use', async () => {
    await service.storeImage({
      userId: 'user-1',
      filename: 'generated-1.png',
      mimeType: 'image/png',
      base64Data: PNG_BASE64,
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        ingestionStatus: FileIngestionStatus.COMPLETED,
        extractedText: null,
      }),
    );
    expect(processFile).not.toHaveBeenCalled();
  });

  it('stores a published share copy COMPLETED and without expiry', async () => {
    await service.createPublishedCopy('source', OWNER);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        ingestionStatus: FileIngestionStatus.COMPLETED,
        retentionExpiresAt: null,
      }),
    );
    expect(processFile).not.toHaveBeenCalled();
  });

  it('never makes a public copy of media fetched from a platform', async () => {
    source = { ...source, provenance: { origin: 'platform', platform: 'youtube' } };

    expect(await service.createPublishedCopy('source', OWNER)).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('a copy keeps the origin of its source', async () => {
    source = { ...source, provenance: { origin: 'link' } };

    await service.createPublishedCopy('source', OWNER);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ provenance: { origin: 'link' } }),
    );
  });
});
