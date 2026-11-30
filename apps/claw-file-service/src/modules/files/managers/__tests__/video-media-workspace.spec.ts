// 2026-11-30: a video workspace read the base64 column and decoded it, holding the video about
// three times over. It now copies the file on disk; the column is only the fallback.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MediaSourceUnreadableError } from '../../../../common/errors';
import { VideoMediaManager } from '../video-media.manager';

const { storage } = vi.hoisted(() => ({ storage: { root: '' } }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_STORAGE_PATH: storage.root })) },
}));

const ON_DISK = Buffer.from('the bytes on disk');
const IN_COLUMN = Buffer.from('the bytes in the column');

describe('VideoMediaManager.withWorkspace', () => {
  let stored: string;

  beforeAll(() => {
    storage.root = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-video-'));
    stored = path.join(storage.root, 'clip.mp4');
    fs.writeFileSync(stored, ON_DISK);
  });

  afterAll(() => {
    fs.rmSync(storage.root, { recursive: true, force: true });
  });

  const run = async (
    storagePath: string,
    column: string | null,
  ): Promise<{ bytes: Buffer; columnRead: number; inputPath: string }> => {
    const findStoredContent = vi.fn(async () => column);
    const manager = new VideoMediaManager({ findStoredContent } as never);
    return manager.withWorkspace({ id: 'video-1', storagePath }, async ({ inputPath }) => ({
      bytes: fs.readFileSync(inputPath),
      columnRead: findStoredContent.mock.calls.length,
      inputPath,
    }));
  };

  it('copies the stored file and never reads the column, then removes the copy', async () => {
    const result = await run(stored, IN_COLUMN.toString('base64'));

    expect(result.bytes).toEqual(ON_DISK);
    expect(result.columnRead).toBe(0);
    expect(fs.existsSync(result.inputPath)).toBe(false);
    expect(fs.readFileSync(stored)).toEqual(ON_DISK);
  });

  it('reads the column when there is no file on disk', async () => {
    const result = await run(path.join(storage.root, 'gone.mp4'), IN_COLUMN.toString('base64'));

    expect(result.bytes).toEqual(IN_COLUMN);
    expect(result.columnRead).toBe(1);
  });

  it('refuses a path outside the storage root and uses the column', async () => {
    const outside = path.join(os.tmpdir(), 'claw-outside-the-root.mp4');
    fs.writeFileSync(outside, Buffer.from('not ours'));
    try {
      const result = await run(outside, IN_COLUMN.toString('base64'));
      expect(result.bytes).toEqual(IN_COLUMN);
    } finally {
      fs.rmSync(outside, { force: true });
    }
  });

  it('says the source is unreadable when neither exists', async () => {
    await expect(run(path.join(storage.root, 'gone.mp4'), null)).rejects.toBeInstanceOf(
      MediaSourceUnreadableError,
    );
  });
});
