import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { openStoredFile, readStagedEntry, sendStoredFile } from '../file-storage.utility';

const root = mkdtempSync(join(tmpdir(), 'claw-stored-'));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ FILE_STORAGE_PATH: root, ZIP_TEMP_EXTRACTION_PATH: join(root, 'staging') }),
  },
}));

const storedPath = join(root, 'report.txt');
const body = Buffer.from('safety inspection line\n'.repeat(50_000));
writeFileSync(storedPath, body);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('streaming a stored file (stress test 2026-11-29)', () => {
  it('reports the size on disk and sends every byte', async () => {
    const stored = await openStoredFile(storedPath);
    const received: Buffer[] = [];
    const sink = new PassThrough();
    sink.on('data', (chunk: Buffer) => received.push(chunk));

    await sendStoredFile(stored.stream, sink);

    expect(stored.sizeBytes).toBe(body.length);
    expect(Buffer.concat(received).equals(body)).toBe(true);
  });

  it('refuses a path outside the storage root', async () => {
    await expect(openStoredFile(join(root, '..', 'elsewhere.txt'))).rejects.toThrow(
      'Path traversal detected',
    );
  });

  it('fails before anything is sent when the file is gone', async () => {
    await expect(openStoredFile(join(root, 'missing.txt'))).rejects.toThrow('ENOENT');
  });

  it('does not fail the request when the reader leaves mid-download', async () => {
    const stored = await openStoredFile(storedPath);
    const leaving = new Writable({
      write(_chunk, _encoding, done) {
        done(new Error('socket closed'));
      },
    });

    await expect(sendStoredFile(stored.stream, leaving)).resolves.toBeUndefined();
    expect(stored.stream.destroyed).toBe(true);
  });
});

describe('reading a staged archive entry', () => {
  it('refuses a path outside the staging directory', () => {
    expect(() => readStagedEntry(storedPath)).toThrow('Path traversal detected');
  });
});
