import { createWriteStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { OMNI_CLIP_DIRECTORY_PREFIX } from '../constants/video-clip-stream.constants';
import {
  OMNI_OPERATION_PREFIX,
  VIDEO_OMNI_RESULT_TTL_MS,
} from '../constants/video-generation.constants';
import type { OmniClipFile, StoredClip } from '../types/video-clip-stream.types';

/** A streamed clip passed the size cap; the half-written file is already gone. */
export class ClipTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super('the clip is larger than the allowed size');
    this.name = 'ClipTooLargeError';
  }
}

/**
 * Finished Gemini Omni clips, kept as files in a private temp folder between the start call and the poll and
 * download that follow it. Only the id, the path and the size are in memory: a clip is written as a stream
 * (`putStream`) or from bytes the caller already holds (`put`), and is read back as a file (`claim`) the store
 * step streams to file-service. A restart loses them (the folder is new each time); a job whose vendor keeps
 * it (`omni-job:`) reads it again, any other ends with NO_VIDEO_RETURNED and the hold is released. Any provider's clip that arrives as a stream is kept the same way.
 */
export class OmniClipStore {
  private static readonly clips = new Map<string, StoredClip>();
  private static directory: string | undefined;

  /** For a caller that already holds the bytes; the file is written before this returns. */
  static put(bytes: Buffer, measuredSeconds?: number): string {
    OmniClipStore.dropExpired();
    const { operationId, path } = OmniClipStore.newSlot();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fresh name inside this process's private temp folder
    writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' });
    OmniClipStore.clips.set(operationId, {
      path,
      sizeBytes: bytes.length,
      storedAt: Date.now(),
      ...(measuredSeconds === undefined ? {} : { measuredSeconds }),
    });
    return operationId;
  }

  /** A clip that arrives as a stream: written as it comes, never held. Over `maxBytes` it is refused. */
  static async putStream(source: Readable, maxBytes: number): Promise<string> {
    OmniClipStore.dropExpired();
    const { operationId, path } = OmniClipStore.newSlot();
    let written = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done): void {
        written += chunk.length;
        done(written > maxBytes ? new ClipTooLargeError(maxBytes) : null, chunk);
      },
    });
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fresh name inside this process's private temp folder
      const target = createWriteStream(path, { flags: 'wx', mode: 0o600 });
      await pipeline(source, limit, target);
    } catch (error: unknown) {
      await OmniClipStore.removeFile(path);
      throw error;
    }
    OmniClipStore.clips.set(operationId, { path, sizeBytes: written, storedAt: Date.now() });
    return operationId;
  }

  /** The length the clip's own file header gave, when it gave one. */
  static lengthOf(operationId: string): number | undefined {
    return OmniClipStore.clips.get(operationId)?.measuredSeconds;
  }

  static has(operationId: string): boolean {
    OmniClipStore.dropExpired();
    return OmniClipStore.clips.has(operationId);
  }

  /** Hands the clip's file over once; the caller removes it with `removeFile` when it is done. */
  static claim(operationId: string): OmniClipFile | undefined {
    OmniClipStore.dropExpired();
    const clip = OmniClipStore.clips.get(operationId);
    OmniClipStore.clips.delete(operationId);
    return clip === undefined ? undefined : { path: clip.path, sizeBytes: clip.sizeBytes };
  }

  /** The clip's bytes, once, for a caller that cannot read a file; the file is gone afterwards. */
  static take(operationId: string): Buffer | undefined {
    const file = OmniClipStore.claim(operationId);
    if (file === undefined) {
      return undefined;
    }
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- the path this store wrote itself
      return readFileSync(file.path);
    } finally {
      rmSync(file.path, { force: true });
    }
  }

  static async removeFile(path: string): Promise<void> {
    await rm(path, { force: true }).catch(() => undefined);
  }

  private static newSlot(): { operationId: string; path: string } {
    OmniClipStore.directory ??= mkdtempSync(join(tmpdir(), OMNI_CLIP_DIRECTORY_PREFIX));
    const id = crypto.randomUUID();
    return {
      operationId: `${OMNI_OPERATION_PREFIX}${id}`,
      path: join(OmniClipStore.directory, `${id}.mp4`),
    };
  }

  private static dropExpired(): void {
    const oldest = Date.now() - VIDEO_OMNI_RESULT_TTL_MS;
    for (const [id, clip] of OmniClipStore.clips) {
      if (clip.storedAt < oldest) {
        OmniClipStore.clips.delete(id);
        void OmniClipStore.removeFile(clip.path);
      }
    }
  }
}
