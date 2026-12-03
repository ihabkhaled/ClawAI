// Where an uploaded file lives (ADR-254, ADR-259): a folder only its owner and the worker's group can enter
// (0750), a file they can only read (0640), a random name for the folder and a fixed one for the file, and no
// link ever followed. Modes mean nothing on Windows, so the mode checks run where the image runs (Linux).

import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import {
  HIGHLIGHT_UPLOAD_FILE_MODE,
  HIGHLIGHT_UPLOAD_NO_LINKS,
} from '../constants/highlight-upload.constants';

const POSIX = process.platform !== 'win32';
let root: string;
const files = new HighlightUploadFilesAdapter();

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'highlight-mode-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe.skipIf(!POSIX)('modes on disk', () => {
  it('creates the upload folder 0750 and the file 0640, whatever the umask', async () => {
    const previous = process.umask(0o000);
    try {
      const directory = join(root, 'uploads', 'abc123');
      const part = join(directory, 'upload.part');
      await files.prepare(directory, part, 1024n);
      expect((await stat(directory)).mode & 0o777).toBe(0o750);
      expect((await stat(part)).mode & 0o777).toBe(0o640);
      expect(HIGHLIGHT_UPLOAD_FILE_MODE).toBe(0o640);
    } finally {
      process.umask(previous);
    }
  });

  it('keeps the mode when the file is sealed (renamed) as source.bin: it is never widened', async () => {
    const directory = join(root, 'uploads', 'def456');
    const part = join(directory, 'upload.part');
    const source = join(directory, 'source.bin');
    await files.prepare(directory, part, 16n);
    await files.rename(part, source);
    expect((await stat(source)).mode & 0o777).toBe(0o640);
    // No other bit: nothing for "other" in the folder or the file.
    expect((await stat(directory)).mode & 0o007).toBe(0);
    expect((await stat(source)).mode & 0o007).toBe(0);
  });
});

describe('no link is ever followed', () => {
  it('refuses to write through a link planted in the upload folder, and to report a link as a file', async () => {
    const directory = join(root, 'uploads', 'ghi789');
    await mkdir(directory, { recursive: true });
    const secret = join(root, 'secret.txt');
    await writeFile(secret, 'secret');
    const part = join(directory, 'upload.part');
    try {
      await symlink(secret, part);
    } catch {
      return; // creating a link needs a privilege on Windows
    }
    await expect(files.writeAt(part, 0, Buffer.from('overwrite'))).rejects.toThrow();
    expect(await files.fileBytes(part)).toBeNull();
    expect((await stat(secret)).size).toBe(6);
    expect(HIGHLIGHT_UPLOAD_NO_LINKS).not.toBe(0);
  });
});
