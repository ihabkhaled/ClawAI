import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { vi } from 'vitest';
import { ChunkedUploadManager } from '../chunked-upload.manager';
import { FileMediaMetricsService } from '../../../metrics/services/file-media-metrics.service';
import { fileSettingsRegistry } from '../../../tunable-settings/settings/file.settings';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING } from '../../constants/chunked-upload.constants';

const CAP_KEY = fileSettingsRegistry.settings.chunkedUploadMaxOpenSessionsPerUser.key;

// Real disk (a fresh temp dir per test), real fs — only AppConfig is stubbed
// so FILE_STORAGE_PATH points at that temp dir. This proves reassembly
// integrity (byte-for-byte, out-of-order chunk arrival, resume-after-restart
// via getStatus) against the actual file-storage utility contract, not a mock.
let storageRoot: string;

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_STORAGE_PATH: storageRoot })) },
}));

describe('ChunkedUploadManager', () => {
  let manager: ChunkedUploadManager;
  let metrics: FileMediaMetricsService;

  beforeEach(() => {
    storageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'chunked-upload-'));
    metrics = new FileMediaMetricsService();
    manager = new ChunkedUploadManager(createSettingsReader(), metrics);
  });

  afterEach(() => {
    fs.rmSync(storageRoot, { recursive: true, force: true });
  });

  it('reassembles chunks uploaded in order into the exact original bytes', async () => {
    const part1 = Buffer.from('hello ');
    const part2 = Buffer.from('world');
    const session = manager.init('user-1', {
      filename: 'note.webm',
      mimeType: 'audio/webm',
      sizeBytes: part1.length + part2.length,
      totalChunks: 2,
    });

    manager.receiveChunk('user-1', session.uploadId, 0, part1.toString('base64'));
    manager.receiveChunk('user-1', session.uploadId, 1, part2.toString('base64'));

    const { buffer, manifest } = await manager.reassemble('user-1', session.uploadId);
    expect(buffer.toString()).toBe('hello world');
    expect(manifest.sizeBytes).toBe(11);
  });

  it('reassembles correctly when chunks arrive out of order (resume mid-session)', async () => {
    const part1 = Buffer.from('AAAA');
    const part2 = Buffer.from('BBBB');
    const part3 = Buffer.from('CCCC');
    const session = manager.init('user-1', {
      filename: 'clip.webm',
      mimeType: 'video/webm',
      sizeBytes: 12,
      totalChunks: 3,
    });

    manager.receiveChunk('user-1', session.uploadId, 2, part3.toString('base64'));
    manager.receiveChunk('user-1', session.uploadId, 0, part1.toString('base64'));
    manager.receiveChunk('user-1', session.uploadId, 1, part2.toString('base64'));

    const { buffer } = await manager.reassemble('user-1', session.uploadId);
    expect(buffer.toString()).toBe('AAAABBBBCCCC');
  });

  it('reads many chunks into one buffer of the exact size, byte for byte', async () => {
    const original = Buffer.from(
      Array.from({ length: 40 * 1000 }, (_, index) => (index * 7) % 251),
    );
    const chunkBytes = 1000;
    const session = manager.init('user-1', {
      filename: 'big.bin',
      mimeType: 'application/octet-stream',
      sizeBytes: original.length,
      totalChunks: original.length / chunkBytes,
    });
    for (let index = session.totalChunks - 1; index >= 0; index -= 1) {
      const part = original.subarray(index * chunkBytes, (index + 1) * chunkBytes);
      manager.receiveChunk('user-1', session.uploadId, index, part.toString('base64'));
    }

    const { buffer } = await manager.reassemble('user-1', session.uploadId);
    expect(buffer.length).toBe(original.length);
    expect(buffer.equals(original)).toBe(true);
  });

  it('refuses a size mismatch from the chunk sizes alone, before reading a chunk', async () => {
    const session = manager.init('user-1', {
      filename: 'a.bin',
      mimeType: 'application/octet-stream',
      sizeBytes: 8,
      totalChunks: 2,
    });
    manager.receiveChunk('user-1', session.uploadId, 0, Buffer.from('aaaa').toString('base64'));
    manager.receiveChunk('user-1', session.uploadId, 1, Buffer.from('bb').toString('base64'));
    const readSpy = vi.spyOn(fs.promises, 'readFile');

    await expect(manager.reassemble('user-1', session.uploadId)).rejects.toThrow(
      /Reassembled size 6 does not match declared size 8/,
    );
    expect(readSpy).not.toHaveBeenCalled();
    readSpy.mockRestore();
  });

  it('re-uploading the same chunk index is idempotent and does not duplicate it in the manifest', () => {
    const chunk = Buffer.from('data');
    const session = manager.init('user-1', {
      filename: 'a.webm',
      mimeType: 'audio/webm',
      sizeBytes: 4,
      totalChunks: 1,
    });

    manager.receiveChunk('user-1', session.uploadId, 0, chunk.toString('base64'));
    const status = manager.receiveChunk('user-1', session.uploadId, 0, chunk.toString('base64'));

    expect(status.receivedChunks).toEqual([0]);
    expect(status.complete).toBe(true);
  });

  it('getStatus lets a client resume by reporting exactly which chunks already landed', () => {
    const session = manager.init('user-1', {
      filename: 'a.webm',
      mimeType: 'audio/webm',
      sizeBytes: 8,
      totalChunks: 2,
    });
    manager.receiveChunk('user-1', session.uploadId, 1, Buffer.from('bbbb').toString('base64'));

    const status = manager.getStatus('user-1', session.uploadId);
    expect(status.receivedChunks).toEqual([1]);
    expect(status.complete).toBe(false);
  });

  it('rejects a chunk index outside the declared session bounds', () => {
    const session = manager.init('user-1', {
      filename: 'a.webm',
      mimeType: 'audio/webm',
      sizeBytes: 4,
      totalChunks: 1,
    });
    expect(() =>
      manager.receiveChunk('user-1', session.uploadId, 5, Buffer.from('x').toString('base64')),
    ).toThrow(/out of range|outside session bounds/i);
  });

  it('refuses to reassemble a session another user owns, same as a missing session', async () => {
    const session = manager.init('user-1', {
      filename: 'a.webm',
      mimeType: 'audio/webm',
      sizeBytes: 4,
      totalChunks: 1,
    });
    manager.receiveChunk('user-1', session.uploadId, 0, Buffer.from('data').toString('base64'));

    await expect(manager.reassemble('user-2', session.uploadId)).rejects.toThrow(/not found/i);
    expect(() => manager.getStatus('user-2', session.uploadId)).toThrow(/not found/i);
  });

  it('declares the size the session was opened with, to its owner only', () => {
    const session = manager.init('user-1', {
      filename: 'note.txt',
      mimeType: 'text/plain',
      sizeBytes: 11,
      totalChunks: 2,
    });

    expect(manager.declaredSizeBytes('user-1', session.uploadId)).toBe(11);
    // A stranger's session reads exactly like a missing one.
    expect(() => manager.declaredSizeBytes('user-2', session.uploadId)).toThrow(/not found/i);
    expect(() =>
      manager.declaredSizeBytes('user-1', '11111111-2222-3333-4444-555555555555'),
    ).toThrow(/not found/i);
    expect(() => manager.declaredSizeBytes('user-1', '../etc')).toThrow(/invalid upload id/i);
  });

  it('refuses to reassemble an incomplete session', async () => {
    const session = manager.init('user-1', {
      filename: 'a.webm',
      mimeType: 'audio/webm',
      sizeBytes: 8,
      totalChunks: 2,
    });
    manager.receiveChunk('user-1', session.uploadId, 0, Buffer.from('aaaa').toString('base64'));

    await expect(manager.reassemble('user-1', session.uploadId)).rejects.toThrow(/missing/i);
  });

  it('rejects reassembly when the reassembled size does not match the declared size', async () => {
    const session = manager.init('user-1', {
      filename: 'a.webm',
      mimeType: 'audio/webm',
      sizeBytes: 999,
      totalChunks: 1,
    });
    manager.receiveChunk('user-1', session.uploadId, 0, Buffer.from('short').toString('base64'));

    await expect(manager.reassemble('user-1', session.uploadId)).rejects.toThrow(
      /does not match declared size/i,
    );
  });

  it('cleanup removes the session directory so a completed/aborted session leaves nothing behind', () => {
    const session = manager.init('user-1', {
      filename: 'a.webm',
      mimeType: 'audio/webm',
      sizeBytes: 4,
      totalChunks: 1,
    });
    manager.receiveChunk('user-1', session.uploadId, 0, Buffer.from('data').toString('base64'));
    manager.cleanup(session.uploadId);

    expect(() => manager.getStatus('user-1', session.uploadId)).toThrow(/not found/i);
  });
  describe('abort (DELETE files/upload/chunked/:uploadId)', () => {
    const openSession = (userId = 'user-1') =>
      manager.init(userId, {
        filename: 'clip.webm',
        mimeType: 'video/webm',
        sizeBytes: 8,
        totalChunks: 2,
      });

    it("frees the owner's temp chunks at once and answers aborted: true", () => {
      const session = openSession();
      manager.receiveChunk('user-1', session.uploadId, 0, Buffer.from('AAAA').toString('base64'));
      const dir = path.join(storageRoot, '.chunk-sessions', session.uploadId);
      expect(fs.existsSync(dir)).toBe(true);

      expect(manager.abort('user-1', session.uploadId)).toEqual({
        uploadId: session.uploadId,
        aborted: true,
      });
      expect(fs.existsSync(dir)).toBe(false);
    });

    it('is idempotent: a second abort answers aborted: false, never throws', () => {
      const session = openSession();
      manager.abort('user-1', session.uploadId);

      expect(manager.abort('user-1', session.uploadId)).toEqual({
        uploadId: session.uploadId,
        aborted: false,
      });
    });

    it("leaves another user's session untouched and answers like a missing one", () => {
      const session = openSession('user-1');
      manager.receiveChunk('user-1', session.uploadId, 0, Buffer.from('AAAA').toString('base64'));

      expect(manager.abort('user-2', session.uploadId)).toEqual({
        uploadId: session.uploadId,
        aborted: false,
      });
      expect(manager.getStatus('user-1', session.uploadId).receivedChunks).toEqual([0]);
    });

    it('a chunk that arrives after the abort gets the ordinary not-found', () => {
      const session = openSession();
      manager.abort('user-1', session.uploadId);

      expect(() =>
        manager.receiveChunk('user-1', session.uploadId, 1, Buffer.from('BBBB').toString('base64')),
      ).toThrow(/not found/i);
    });
  });

  describe('path guard (CodeQL js/path-injection)', () => {
    const traversalIds = [
      '../../etc/passwd',
      '..',
      'not-a-uuid',
      `${'a'.repeat(8)}-aaaa-aaaa-aaaa-${'a'.repeat(11)}/`,
      '/abs/path',
      String.raw`..\..\windows`,
    ];

    it.each(traversalIds)('rejects upload id %j before any fs access', async (badId) => {
      expect(() => manager.getStatus('user-1', badId)).toThrow(/invalid upload id/i);
      expect(() =>
        manager.receiveChunk('user-1', badId, 0, Buffer.from('x').toString('base64')),
      ).toThrow(/invalid upload id/i);
      await expect(manager.reassemble('user-1', badId)).rejects.toThrow(/invalid upload id/i);
      expect(() => manager.cleanup(badId)).toThrow(/invalid upload id/i);
      expect(manager.abort('user-1', badId)).toEqual({ uploadId: badId, aborted: false });
    });

    it('rejects a non-integer or negative chunk index without writing a file', () => {
      const session = manager.init('user-1', {
        filename: 'a.webm',
        mimeType: 'audio/webm',
        sizeBytes: 4,
        totalChunks: 2,
      });
      const chunk = Buffer.from('x').toString('base64');
      const send = (badIndex: number) => () =>
        manager.receiveChunk('user-1', session.uploadId, badIndex, chunk);
      expect(send(0.5)).toThrow(/not a non-negative integer/i);
      expect(send(Number.NaN)).toThrow(/not a non-negative integer/i);
      expect(send(-1)).toThrow(/outside session bounds/i);
      const dir = path.join(storageRoot, '.chunk-sessions', session.uploadId);
      expect(fs.readdirSync(dir)).toEqual(['manifest.json']);
    });

    // ADR-262: staged chunks are unscanned until complete, so they may never pass the declared size.
    describe('staging is bounded by the declared size and the sessions a user may hold', () => {
      const open = (userId: string, sizeBytes: number, totalChunks = 2): string =>
        manager.init(userId, {
          filename: 'a.bin',
          mimeType: 'application/octet-stream',
          sizeBytes,
          totalChunks,
        }).uploadId;
      const send = (userId: string, uploadId: string, index: number, text: string): unknown =>
        manager.receiveChunk(userId, uploadId, index, Buffer.from(text).toString('base64'));
      const stagedFiles = (uploadId: string): string[] =>
        fs.readdirSync(path.join(storageRoot, '.chunk-sessions', uploadId)).sort();

      it('refuses the chunk that takes the staged bytes over the declared size, and writes none of it', () => {
        const id = open('user-1', 10);
        send('user-1', id, 0, '123456');
        expect(() => send('user-1', id, 1, '78901')).toThrow(/larger than the size/);
        expect(stagedFiles(id)).toEqual(['chunk-0.bin', 'manifest.json']);
      });

      it('accepts chunks that add up to exactly the declared size', () => {
        const id = open('user-1', 10);
        send('user-1', id, 0, '123456');
        expect(send('user-1', id, 1, '7890')).toMatchObject({ complete: true });
      });

      it('refuses one chunk larger than the whole declared file', () => {
        const id = open('user-1', 4, 1);
        expect(() => send('user-1', id, 0, '12345')).toThrow(/larger than the size/);
        expect(stagedFiles(id)).toEqual(['manifest.json']);
      });

      it('counts a re-sent chunk once, whatever its new size', () => {
        const id = open('user-1', 10);
        send('user-1', id, 0, '123456');
        expect(() => send('user-1', id, 0, '1234567890')).not.toThrow();
        expect(() => send('user-1', id, 0, '12345678901')).toThrow(/larger than the size/);
        expect(stagedFiles(id)).toEqual(['chunk-0.bin', 'manifest.json']);
      });

      it('refuses the next open session from a user at the default cap of 10, and only that user', () => {
        for (let opened = 0; opened < CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING; opened += 1) {
          open('user-1', 10);
        }
        expect(() => open('user-1', 10)).toThrow(/Too many uploads are open/);
        expect(() => open('user-2', 10)).not.toThrow();
      });

      it('counts each refusal as too_many_sessions on the metrics scrape', () => {
        for (let opened = 0; opened < CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING; opened += 1) {
          open('user-1', 10);
        }
        expect(() => open('user-1', 10)).toThrow();
        expect(() => open('user-1', 10)).toThrow();
        expect(metrics.render()).toContain(
          'claw_file_chunked_upload_refusals_total{reason="too_many_sessions"} 2',
        );
      });

      it('gives a place back when a session is aborted or completed away', () => {
        const ids = Array.from({ length: CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING }, () =>
          open('user-1', 10),
        );
        manager.abort('user-1', ids[0] as string);
        expect(() => open('user-1', 10)).not.toThrow();
      });

      it('refuses at the cap an admin lowered, read at the next init', async () => {
        const reader = await createLoadedSettingsReader(async () => [storedRow(CAP_KEY, '3')]);
        manager = new ChunkedUploadManager(reader, metrics);
        open('user-1', 10);
        open('user-1', 10);
        open('user-1', 10);
        expect(() => open('user-1', 10)).toThrow(/Too many uploads are open/);
        expect(() => open('user-2', 10)).not.toThrow();
      });

      it('applies a cap lowered while sessions are open to the next init and keeps the open ones', async () => {
        let rows = [storedRow(CAP_KEY, '5')];
        const reader = await createLoadedSettingsReader(async () => rows);
        manager = new ChunkedUploadManager(reader, metrics);
        const ids = Array.from({ length: 4 }, () => open('user-1', 10));
        rows = [storedRow(CAP_KEY, '2', 2)];
        await reader.refresh();
        expect(() => open('user-1', 10)).toThrow(/Too many uploads are open/);
        for (const id of ids) {
          expect(manager.getStatus('user-1', id).uploadId).toBe(id);
        }
      });

      it('serves the default of 10 when the stored value is outside the bounds, never above it', async () => {
        const reader = await createLoadedSettingsReader(async () => [storedRow(CAP_KEY, '50')]);
        manager = new ChunkedUploadManager(reader, metrics);
        for (let opened = 0; opened < CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING; opened += 1) {
          open('user-1', 10);
        }
        expect(() => open('user-1', 10)).toThrow(/Too many uploads are open/);
      });
    });

    it('a sweep skips a stray non-session directory instead of reading through it', () => {
      fs.mkdirSync(path.join(storageRoot, '.chunk-sessions', 'stray'), { recursive: true });
      expect(() =>
        manager.init('user-1', {
          filename: 'a',
          mimeType: 'audio/webm',
          sizeBytes: 1,
          totalChunks: 1,
        }),
      ).not.toThrow();
      expect(fs.existsSync(path.join(storageRoot, '.chunk-sessions', 'stray'))).toBe(true);
    });
  });
});
