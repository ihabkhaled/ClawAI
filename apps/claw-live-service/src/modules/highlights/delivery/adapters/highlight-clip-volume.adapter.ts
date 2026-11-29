import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { type FileHandle, lstat, mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable } from '@nestjs/common';

import {
  HIGHLIGHT_CLIPS_DIRECTORY,
  HIGHLIGHT_PARTIAL_FILE_MARKER,
  HIGHLIGHT_PATH_ID_PATTERN,
} from '../../contracts/constants/highlight-storage.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type {
  HighlightByteRange,
  HighlightFileStream,
  HighlightStoredFile,
  HighlightStorePutRequest,
} from '../../contracts/types/highlight-clip-store.types';
import {
  HIGHLIGHT_CLIP_STORE_ROOT,
  HIGHLIGHT_STORE_COPY_SUFFIX,
  HIGHLIGHT_STORE_EXTENSIONS,
  HIGHLIGHT_STORE_FILE_NAME_PATTERN,
} from '../constants/highlight-delivery.constants';

/**
 * The clip volume (ClipStorePort). A path is only ever the root, `clips`, a checked job id and a
 * checked server-built file name; a link is never followed. A file appears under its final name
 * complete: it is copied beside it and renamed.
 */
@Injectable()
export class HighlightClipVolumeAdapter implements ClipStorePort {
  constructor(@Inject(HIGHLIGHT_CLIP_STORE_ROOT) private readonly root: string) {}

  async put(request: HighlightStorePutRequest): Promise<HighlightStoredFile> {
    const { jobId, fileName, sourcePath, signal } = request;
    const extension = HIGHLIGHT_STORE_EXTENSIONS[request.kind];
    if (extension === undefined || !fileName.endsWith(`.${extension}`)) {
      throw new RangeError('this kind of file does not belong on the clip volume');
    }
    const relativePath = `${HIGHLIGHT_CLIPS_DIRECTORY}/${jobId}/${fileName}`;
    const target = this.resolve(relativePath);
    if (target === null) throw new RangeError('not a clip volume name');
    if (!(await lstat(sourcePath)).isFile()) throw new RangeError('the source is not a file');
    await mkdir(target.directory, { recursive: true });
    await this.assertRealDirectory(target.directory);
    const copy = `${target.path}${HIGHLIGHT_PARTIAL_FILE_MARKER}${HIGHLIGHT_STORE_COPY_SUFFIX}${randomUUID()}`;
    const hash = createHash('sha256');
    let bytes = 0;
    const measure = new Transform({
      transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
        hash.update(chunk);
        bytes += chunk.length;
        done(null, chunk);
      },
    });
    try {
      await pipeline(
        createReadStream(sourcePath),
        measure,
        createWriteStream(copy, { flags: 'wx' }),
        { signal },
      );
      await rename(copy, target.path);
    } catch (error: unknown) {
      await rm(copy, { force: true });
      throw error;
    }
    return { relativePath, bytes: BigInt(bytes), sha256: hash.digest('hex') };
  }

  async openRange(
    relativePath: string,
    range: HighlightByteRange | null,
  ): Promise<HighlightFileStream> {
    const handle = await this.openFile(relativePath);
    try {
      const stats = await handle.stat();
      const start = range?.start ?? 0;
      const end = Math.min(range?.end ?? stats.size - 1, stats.size - 1);
      if (!stats.isFile() || start < 0 || start > end) throw this.missing();
      // The stream owns the handle from here and closes it.
      return {
        stream: handle.createReadStream({ start, end, autoClose: true }),
        totalBytes: stats.size,
        start,
        end,
      };
    } catch (error: unknown) {
      await handle.close();
      throw error;
    }
  }

  /** Idempotent: a file that is not there is deleted already. A foreign path deletes nothing. */
  async delete(relativePath: string): Promise<void> {
    const target = this.resolve(relativePath);
    if (target === null) throw new RangeError('not a clip volume name');
    if (!(await this.isRealDirectory(target.directory))) return;
    // rm removes a link itself, never what it points at.
    await rm(target.path, { force: true });
  }

  private async openFile(relativePath: string): Promise<FileHandle> {
    const target = this.resolve(relativePath);
    if (target === null || !(await this.isRealDirectory(target.directory))) throw this.missing();
    try {
      const linkStats = await lstat(target.path);
      if (!linkStats.isFile()) throw this.missing();
      // O_NOFOLLOW (absent on Windows, which production never uses) closes the check-to-open gap.
      return await open(target.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    } catch (error: unknown) {
      if (error instanceof HighlightError) throw error;
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT' || code === 'ELOOP') throw this.missing();
      throw error;
    }
  }

  /** `clips/<jobId>/<fileName>` as absolute paths, or null for any other shape. */
  private resolve(relativePath: string): { directory: string; path: string } | null {
    const [area, jobId, fileName, extra] = relativePath.split('/', 4);
    if (
      area !== HIGHLIGHT_CLIPS_DIRECTORY ||
      extra !== undefined ||
      jobId === undefined ||
      fileName === undefined ||
      !HIGHLIGHT_PATH_ID_PATTERN.test(jobId) ||
      !HIGHLIGHT_STORE_FILE_NAME_PATTERN.test(fileName)
    ) {
      return null;
    }
    const directory = join(this.root, HIGHLIGHT_CLIPS_DIRECTORY, jobId);
    return { directory, path: join(directory, fileName) };
  }

  private async assertRealDirectory(path: string): Promise<void> {
    if (!(await this.isRealDirectory(path))) throw new RangeError('not a clip directory');
  }

  private async isRealDirectory(path: string): Promise<boolean> {
    try {
      // lstat: a link to a directory is not a directory here.
      return (await lstat(path)).isDirectory();
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private missing(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
  }
}
