import { type Mock, vi } from 'vitest';
// A video note over one chunk arrives through the chunked path, so its speech hints must reach
// extraction there as well as on the single-shot upload.

import { FilesService } from '../files.service';

vi.mock('../../../../common/utilities', () => ({
  verifyAccessToken: vi.fn(),
  saveFile: vi.fn(),
  writeStoredFile: vi.fn().mockResolvedValue('/data/uploads/x.txt'),
  deleteFile: vi.fn(),
  readFile: vi.fn(),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_RETENTION_DAYS: 0 })) },
}));

const TEXT = Buffer.from('plain text');

describe('FilesService chunked upload speech hints', () => {
  let processFile: Mock;
  let service: FilesService;

  beforeEach(() => {
    processFile = vi.fn().mockResolvedValue(undefined);
    const create = vi.fn().mockResolvedValue({
      id: 'file-1',
      userId: 'user-1',
      filename: 'note.txt',
      mimeType: 'text/plain',
      sizeBytes: TEXT.length,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    service = new FilesService(
      { create } as never,
      {} as never,
      { publish: vi.fn() } as never,
      {
        runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
        getSanitizedFilename: vi.fn((name: string) => name),
      } as never,
      {
        declaredSizeBytes: vi.fn().mockReturnValue(TEXT.length),
        reassemble: vi.fn(() => ({
          manifest: { filename: 'note.txt', mimeType: 'text/plain', totalChunks: 2 },
          buffer: TEXT,
        })),
        cleanup: vi.fn(),
      } as never,
      { processFile, requestVideoProcessing: vi.fn(), updateIngestionStatus: vi.fn() },
      {} as never,
    );
  });

  it('passes the language and context on to extraction', async () => {
    await service.completeChunkedUpload('user-1', 'upload-1', {
      sttLanguageHint: 'ar-EG',
      sttContext: 'gold price',
    });
    expect(processFile).toHaveBeenCalledWith(expect.objectContaining({ id: 'file-1' }), {
      languageHint: 'ar-EG',
      context: 'gold price',
    });
  });

  it('calls extraction as before when the client sent no hints', async () => {
    await service.completeChunkedUpload('user-1', 'upload-1');
    expect(processFile.mock.calls[0]).toHaveLength(1);
  });
});
