import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { readStoredFile, saveFile, writeStoredFile } from '../file-storage.utility';

const root = mkdtempSync(join(tmpdir(), 'claw-stored-async-'));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ FILE_STORAGE_PATH: root }) },
}));

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

// 2026-11-29: the upload path wrote and read whole files of up to 50 MB with the synchronous
// calls, which held every other request (the Files list among them) for the length of the write.
describe('writeStoredFile and readStoredFile', () => {
  it('store the same bytes, at the same place, as saveFile', async () => {
    const body = Buffer.from('safety inspection line\n'.repeat(20_000));

    const asyncPath = await writeStoredFile('1-report.txt', body);
    const syncPath = saveFile('2-report.txt', body);

    expect(asyncPath).toBe(join(root, '1-report.txt'));
    expect(syncPath).toBe(join(root, '2-report.txt'));
    expect(readFileSync(asyncPath).equals(body)).toBe(true);
    expect((await readStoredFile(asyncPath)).equals(body)).toBe(true);
  });

  it('keeps only the basename and replaces unsafe characters, like saveFile', async () => {
    const stored = await writeStoredFile('../../escape/we ird:name.txt', Buffer.from('x'));

    expect(stored).toBe(join(root, 'we_ird_name.txt'));
    expect(existsSync(join(root, '..', 'escape'))).toBe(false);
  });

  it('writes an empty file', async () => {
    const stored = await writeStoredFile('empty.txt', Buffer.alloc(0));

    expect((await readStoredFile(stored)).length).toBe(0);
  });

  it('refuses to read a path outside the storage root', async () => {
    await expect(readStoredFile(join(root, '..', 'elsewhere.txt'))).rejects.toThrow(
      'Path traversal detected',
    );
  });

  it('fails when the file is gone', async () => {
    await expect(readStoredFile(join(root, 'missing.txt'))).rejects.toThrow('ENOENT');
  });
});
