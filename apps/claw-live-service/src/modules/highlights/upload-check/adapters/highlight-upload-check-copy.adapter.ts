/* eslint-disable security/detect-non-literal-fs-filename -- every path is built here from the worker's own volume root, a validated id and a number; no user text reaches it */
import { constants } from 'node:fs';
import { chmod, mkdir, open, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { HIGHLIGHT_WORK_DIRECTORY } from '../../contracts/constants/highlight-storage.constants';
import {
  HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY,
  HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY_MODE,
  HIGHLIGHT_UPLOAD_CHECK_COPY_READ_BYTES,
  HIGHLIGHT_UPLOAD_CHECK_COPY_SEALED_MODE,
  HIGHLIGHT_UPLOAD_CHECK_COPY_WRITE_MODE,
  HIGHLIGHT_UPLOAD_MISSING_PATH_CODES,
  HIGHLIGHT_UPLOAD_NO_LINKS,
} from '../constants/highlight-upload-check.constants';

/**
 * The only file the upload check WRITES: a worker-private copy of the upload it is checking, in the worker's own work
 * volume (never the uploads volume, which is read-only here). The copy is created exclusively (an existing name is
 * never reused), read-only once whole, and removed by the caller. Nothing else in the module opens a file for writing.
 */
@Injectable()
export class HighlightUploadCheckCopyAdapter {
  /** `<root>/work/upload-check/<id>-g<generation>.bin`; the id is one path segment (the caller checked it). */
  pathOf(root: string, uploadId: string, generation: number): string {
    return join(
      root,
      HIGHLIGHT_WORK_DIRECTORY,
      HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY,
      `${uploadId}-g${String(generation)}.bin`,
    );
  }

  /**
   * Copies `source` into `target` (created exclusively, mode 0600, then 0400) and returns the bytes written. It stops
   * one byte past `expectedBytes`, so a file that grew is reported longer than it was recorded. A link is never
   * followed at the source. Throws the system's error (ENOENT: the source is gone; ENOSPC: no room) or the abort reason.
   */
  async copy(
    source: string,
    target: string,
    expectedBytes: bigint,
    signal: AbortSignal,
  ): Promise<bigint> {
    await mkdir(join(target, '..'), {
      recursive: true,
      mode: HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY_MODE,
    });
    await this.remove(target);
    const from = await open(source, constants.O_RDONLY | HIGHLIGHT_UPLOAD_NO_LINKS);
    try {
      const to = await open(
        target,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
        HIGHLIGHT_UPLOAD_CHECK_COPY_WRITE_MODE,
      );
      let written = 0n;
      try {
        const buffer = Buffer.allocUnsafe(HIGHLIGHT_UPLOAD_CHECK_COPY_READ_BYTES);
        while (written <= expectedBytes) {
          signal.throwIfAborted();
          const { bytesRead } = await from.read(buffer, 0, buffer.length, null);
          if (bytesRead === 0) break;
          await to.write(buffer, 0, bytesRead);
          written += BigInt(bytesRead);
        }
      } finally {
        await to.close();
      }
      await chmod(target, HIGHLIGHT_UPLOAD_CHECK_COPY_SEALED_MODE);
      return written;
    } finally {
      await from.close();
    }
  }

  /**
   * Removes the copies of the same upload that EARLIER claims left (a crashed claim leaks up to 2 GiB under its own
   * name `<id>-g<n>.bin`). Only this id and only lower generations; another upload's copy and a higher one stay.
   * Best effort: it never throws.
   */
  async removeSuperseded(root: string, uploadId: string, generation: number): Promise<void> {
    const directory = join(root, HIGHLIGHT_WORK_DIRECTORY, HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY);
    const prefix = `${uploadId}-g`;
    try {
      for (const name of await readdir(directory)) {
        if (!name.startsWith(prefix) || !name.endsWith('.bin')) continue;
        const earlier = name.slice(prefix.length, -'.bin'.length);
        if (/^\d{1,9}$/u.test(earlier) && Number(earlier) < generation) {
          await this.remove(join(directory, name)).catch(() => null);
        }
      }
    } catch {
      return;
    }
  }

  /** Removes the copy; a missing one is done. A read-only file is made writable first where the system needs it. */
  async remove(path: string): Promise<void> {
    try {
      await unlink(path);
    } catch (error: unknown) {
      if (this.isMissing(error)) return;
      // A read-only file cannot be unlinked on every system: make it writable, then remove it.
      if (!(
        error instanceof Error &&
        'code' in error &&
        ['EPERM', 'EACCES'].includes(String(error.code))
      )) {
        throw error;
      }
      await chmod(path, HIGHLIGHT_UPLOAD_CHECK_COPY_WRITE_MODE).catch(() => null);
      await unlink(path).catch((again: unknown) => {
        if (!this.isMissing(again)) throw again;
      });
    }
  }

  /**
   * Removes the copies of checks that died with their worker: files of this folder older than `maxAgeMs`. A fresh
   * one (a check in flight, on this or another replica) is never touched. Best effort: it never throws.
   */
  async purgeStale(root: string, maxAgeMs: number): Promise<number> {
    const directory = join(root, HIGHLIGHT_WORK_DIRECTORY, HIGHLIGHT_UPLOAD_CHECK_COPY_DIRECTORY);
    let removed = 0;
    try {
      for (const name of await readdir(directory)) {
        const path = join(directory, name);
        const stats = await stat(path).catch(() => null);
        if (stats?.isFile() === true && Date.now() - stats.mtimeMs > maxAgeMs) {
          await this.remove(path);
          removed += 1;
        }
      }
    } catch {
      return removed;
    }
    return removed;
  }

  private isMissing(error: unknown): boolean {
    return (
      error instanceof Error &&
      'code' in error &&
      HIGHLIGHT_UPLOAD_MISSING_PATH_CODES.has(String(error.code))
    );
  }
}
