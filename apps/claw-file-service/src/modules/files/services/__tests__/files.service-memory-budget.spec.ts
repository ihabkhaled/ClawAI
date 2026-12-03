import { type Mock, vi } from 'vitest';
// 2026-11-29: six 45 MB uploads finishing together peaked the service near 1.5 GB, because each
// holds the whole file several times over (bytes, base64 copy, database driver copies). Finishing
// an upload now waits for its place in the memory budget before a byte is read.

import { FilesService } from '../files.service';
import { EntityNotFoundException } from '../../../../common/errors';

vi.mock('../../../../common/utilities', () => {
  const saveFile = vi.fn().mockReturnValue('/data/uploads/x.txt');
  return {
    verifyAccessToken: vi.fn(),
    saveFile,
    writeStoredFile: vi.fn(async (name: string, content: Buffer) => saveFile(name, content)),
    deleteFile: vi.fn(),
    readFile: vi.fn(),
  };
});

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_RETENTION_DAYS: 0 })) },
}));

const MIB = 1024 * 1024;
const TEXT = Buffer.from('plain text');

describe('FilesService finishes large uploads inside the memory budget', () => {
  let running: number;
  let peak: number;
  let reassemble: Mock;
  let declaredSizeBytes: Mock;
  let create: Mock;
  let service: FilesService;

  beforeEach(() => {
    running = 0;
    peak = 0;
    declaredSizeBytes = vi.fn().mockReturnValue(60 * MIB);
    reassemble = vi.fn(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return {
        manifest: { filename: 'big.txt', mimeType: 'text/plain', totalChunks: 2 },
        buffer: TEXT,
      };
    });
    create = vi.fn(async (record: { filename: string }) => ({
      id: 'file-1',
      userId: 'user-1',
      filename: record.filename,
      mimeType: 'text/plain',
      sizeBytes: TEXT.length,
    }));
    service = new FilesService(
      { create } as never,
      {} as never,
      { publish: vi.fn() } as never,
      {
        runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
        getSanitizedFilename: vi.fn((name: string) => name),
      } as never,
      { declaredSizeBytes, reassemble, cleanup: vi.fn() } as never,
      {
        processFile: vi.fn().mockResolvedValue(undefined),
        requestVideoProcessing: vi.fn(),
        updateIngestionStatus: vi.fn(),
      },
      {} as never,
    );
  });

  it('reads one 60 MB upload at a time, however many finish together', async () => {
    const finished = await Promise.all(
      ['up-1', 'up-2', 'up-3', 'up-4'].map((id) => service.completeChunkedUpload('user-1', id)),
    );
    expect(finished).toHaveLength(4);
    expect(create).toHaveBeenCalledTimes(4);
    expect(peak).toBe(1);
    expect(reassemble).toHaveBeenCalledTimes(4);
  });

  it('lets uploads that fit together finish together', async () => {
    declaredSizeBytes.mockReturnValue(30 * MIB);
    await Promise.all(
      ['up-1', 'up-2', 'up-3'].map((id) => service.completeChunkedUpload('user-1', id)),
    );
    expect(peak).toBe(2);
  });

  it('never waits for small uploads', async () => {
    declaredSizeBytes.mockReturnValue(200_000);
    await Promise.all(
      ['up-1', 'up-2', 'up-3'].map((id) => service.completeChunkedUpload('user-1', id)),
    );
    expect(peak).toBe(3);
  });

  it("answers a stranger's or missing session before reading anything", async () => {
    declaredSizeBytes.mockImplementation(() => {
      throw new EntityNotFoundException('UploadSession', 'up-9');
    });
    await expect(service.completeChunkedUpload('user-2', 'up-9')).rejects.toBeInstanceOf(
      EntityNotFoundException,
    );
    expect(reassemble).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('gives its place back when an upload fails, so the next one still finishes', async () => {
    reassemble.mockRejectedValueOnce(new Error('chunk missing'));
    const first = service.completeChunkedUpload('user-1', 'up-1');
    const second = service.completeChunkedUpload('user-1', 'up-2');
    await expect(first).rejects.toThrow('chunk missing');
    await expect(second).resolves.toMatchObject({ id: 'file-1' });
  });

  // 2026-11-30: the sibling-service store routes held whole files with no bound.
  it('stores one large generated clip at a time', async () => {
    const clip = Buffer.alloc(45 * MIB).toString('base64');
    let storing = 0;
    let most = 0;
    create.mockImplementation(async () => {
      storing += 1;
      most = Math.max(most, storing);
      await new Promise((resolve) => setTimeout(resolve, 5));
      storing -= 1;
      return { id: 'clip-1', userId: 'user-1' };
    });

    await Promise.all(
      [1, 2, 3].map(() =>
        service.storeGeneratedVideo({
          userId: 'user-1',
          filename: 'clip.mp4',
          mimeType: 'video/mp4',
          base64Data: clip,
        }),
      ),
    );

    expect(create).toHaveBeenCalledTimes(3);
    expect(most).toBe(1);
  });
});
