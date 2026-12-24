import { describe, expect, it, vi } from 'vitest';

import { isVideoPlaceholderRow } from '../../utilities/effective-ingestion.utility';
import { FilesService } from '../files.service';

vi.mock('../../../../common/utilities', () => ({
  verifyAccessToken: vi.fn(),
  saveFile: vi.fn(),
  writeStoredFile: vi.fn(async () => '/data/uploads/x'),
  deleteFile: vi.fn(),
  readFile: vi.fn(),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_RETENTION_DAYS: 0 })) },
}));

function setup() {
  const processFile = vi.fn(async () => {});
  const saveExtractionResult = vi.fn(
    async (_id: string, _result: { extractedText: string | null; status: string }) => {},
  );
  const create = vi.fn(async (data: Record<string, unknown>) => ({ id: 'f1', ...data }));
  const service = new FilesService(
    { create, saveExtractionResult } as never,
    {} as never,
    { publish: vi.fn() } as never,
    {
      runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
      getSanitizedFilename: (name: string) => name,
    } as never,
    {} as never,
    { processFile } as never,
    {} as never,
  );
  const store = (mimeType: string, options?: { handBack: boolean }, extra: object = {}) =>
    service.createInternalFile(
      {
        userId: 'u1',
        filename: 'a.bin',
        mimeType,
        contentBase64: Buffer.from('bytes').toString('base64'),
        ...extra,
      },
      options,
    );
  return { store, create, processFile, saveExtractionResult };
}

describe('a handed-back audio, video or archive is never processed (no transcription charge)', () => {
  it.each(['audio/mpeg', 'video/mp4', 'application/zip', 'application/x-7z-compressed'])(
    '%s is stored as completed with no job',
    async (mimeType) => {
      const { store, processFile, saveExtractionResult } = setup();

      await store(mimeType, { handBack: true });

      expect(processFile).not.toHaveBeenCalled();
      const saved = saveExtractionResult.mock.calls[0]?.[1];
      expect(saved?.status).toBe('COMPLETED');
      // Not the video placeholder: a poll must not heal it into a charged job later.
      expect(
        isVideoPlaceholderRow({ mimeType, extractedText: saved?.extractedText ?? null } as never),
      ).toBe(false);
    },
  );

  it('a handed-back text file is read as usual', async () => {
    const { store, processFile } = setup();

    await store('text/plain', { handBack: true });

    expect(processFile).toHaveBeenCalled();
  });

  it('platform media stored to be read keeps its origin and is read', async () => {
    const { store, create, processFile } = setup();
    const provenance = { origin: 'platform', platform: 'YOUTUBE' };

    await store('video/mp4', undefined, { provenance });

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ provenance }));
    expect(processFile).toHaveBeenCalled();
  });

  it('an ordinary internal upload of audio is processed as before', async () => {
    const { store, processFile } = setup();

    await store('audio/mpeg');

    expect(processFile).toHaveBeenCalled();
  });
});
