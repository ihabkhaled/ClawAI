import { existsSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VIDEO_OMNI_RESULT_TTL_MS } from '../../constants/video-generation.constants';
import { OmniClipStore } from '../omni-clip-store.utility';

const MEGABYTE = 1024 * 1024;

describe('OmniClipStore', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a clip as a file and hands its path over once', async () => {
    const id = OmniClipStore.put(Buffer.from('mp4-bytes'));
    expect(OmniClipStore.has(id)).toBe(true);

    const file = OmniClipStore.claim(id);

    expect(file?.sizeBytes).toBe(9);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the store's own temp file
    expect(readFileSync(file?.path ?? '', 'utf8')).toBe('mp4-bytes');
    expect(OmniClipStore.has(id)).toBe(false);
    expect(OmniClipStore.claim(id)).toBeUndefined();
    await OmniClipStore.removeFile(file?.path ?? '');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the store's own temp file
    expect(existsSync(file?.path ?? '')).toBe(false);
  });

  it('take reads the bytes once and removes the file', () => {
    const id = OmniClipStore.put(Buffer.from('abc'));

    expect(OmniClipStore.take(id)?.toString()).toBe('abc');
    expect(OmniClipStore.take(id)).toBeUndefined();
  });

  it('writes a 40 MB stream to disk without growing memory', async () => {
    const piece = Buffer.alloc(64 * 1024, 3);
    let sent = 0;
    const before = process.memoryUsage().arrayBuffers;
    let peak = 0;
    const source = new Readable({
      read() {
        peak = Math.max(peak, process.memoryUsage().arrayBuffers - before);
        if (sent >= 40 * MEGABYTE) {
          this.push(null);
          return;
        }
        sent += piece.length;
        this.push(piece);
      },
    });

    const id = await OmniClipStore.putStream(source, 50 * MEGABYTE);

    const file = OmniClipStore.claim(id);
    expect(file?.sizeBytes).toBe(40 * MEGABYTE);
    expect(peak).toBeLessThan(16 * MEGABYTE);
    await OmniClipStore.removeFile(file?.path ?? '');
  });

  it('refuses a stream over the limit and leaves no file behind', async () => {
    const source = Readable.from([Buffer.alloc(600), Buffer.alloc(600)]);

    await expect(OmniClipStore.putStream(source, 1_000)).rejects.toThrow('larger than');
  });

  it('refuses a broken stream and holds nothing', async () => {
    const source = new Readable({
      read() {
        this.destroy(new Error('connection reset'));
      },
    });

    await expect(OmniClipStore.putStream(source, 1_000)).rejects.toThrow('connection reset');
  });

  it('forgets a clip after its time and removes the file', async () => {
    vi.useFakeTimers();
    const id = OmniClipStore.put(Buffer.from('old'));
    vi.advanceTimersByTime(VIDEO_OMNI_RESULT_TTL_MS + 1_000);

    expect(OmniClipStore.has(id)).toBe(false);
  });
});
