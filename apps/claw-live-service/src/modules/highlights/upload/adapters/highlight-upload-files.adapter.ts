import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { isMissingPathError } from '../../media/utilities/highlight-media-path.utility';
import {
  HIGHLIGHT_UPLOAD_FILE_MODE,
  HIGHLIGHT_UPLOAD_NO_LINKS,
} from '../constants/highlight-upload.constants';

/**
 * The only file-system access of the upload package. Callers pass paths built by
 * `highlight-upload-path.utility` (volume root, `uploads`, a validated id, a fixed name); a link is
 * never followed and no name a user chose reaches a path.
 */
@Injectable()
export class HighlightUploadFilesAdapter {
  /** Makes the folder and a sparse file of the final size, so a chunk can be written anywhere. */
  async prepare(directory: string, partPath: string, sizeBytes: bigint): Promise<void> {
    await mkdir(directory, { recursive: true, mode: 0o750 });
    const handle = await open(partPath, 'wx', HIGHLIGHT_UPLOAD_FILE_MODE);
    try {
      await handle.truncate(Number(sizeBytes));
    } finally {
      await handle.close();
    }
  }

  /** Writes all of `data` at `offset`. The file must exist (it is never created here). */
  async writeAt(path: string, offset: number, data: Buffer): Promise<void> {
    // Proven a Buffer here too, with the guards CodeQL recognises, before any `.length` read.
    if (Array.isArray(data) || typeof data === 'string' || !(data instanceof Buffer)) {
      throw new TypeError('A chunk must be a Buffer');
    }
    const handle = await open(path, constants.O_RDWR | HIGHLIGHT_UPLOAD_NO_LINKS);
    try {
      let written = 0;
      while (written < data.length) {
        const result = await handle.write(data, written, data.length - written, offset + written);
        written += result.bytesWritten;
      }
    } finally {
      await handle.close();
    }
  }

  /** Flushes a finished file to the disk before it is checked and handed to a worker. */
  async flush(path: string): Promise<void> {
    // Read-write on purpose: fsync of a read-only handle fails on some systems.
    const handle = await open(path, constants.O_RDWR | HIGHLIGHT_UPLOAD_NO_LINKS);
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  /** The size of a regular file; null for anything else (a link included) or a missing one. */
  async fileBytes(path: string): Promise<bigint | null> {
    try {
      const stats = await lstat(path);
      return stats.isFile() ? BigInt(stats.size) : null;
    } catch (error: unknown) {
      if (isMissingPathError(error)) return null;
      throw error;
    }
  }

  /** True when `path` is a real folder (a link is not). */
  async hasDirectory(path: string): Promise<boolean> {
    try {
      return (await lstat(path)).isDirectory();
    } catch (error: unknown) {
      if (isMissingPathError(error)) return false;
      throw error;
    }
  }

  rename(from: string, to: string): Promise<void> {
    return rename(from, to);
  }

  /** Removes a folder and what is in it; a link inside is unlinked, never walked. Missing is done. */
  removeDirectory(path: string): Promise<void> {
    return rm(path, { recursive: true, force: true });
  }

  /** Size and sha256, streamed. */
  async sha256(path: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    return hash.digest('hex');
  }

  /** Free bytes of the volume holding `path` (or its nearest existing parent); null if unknown. */
  async freeBytes(path: string): Promise<bigint | null> {
    let current = path;
    for (;;) {
      try {
        const volume = await statfs(current, { bigint: true });
        return volume.bavail * volume.bsize;
      } catch (error: unknown) {
        const parent = dirname(current);
        if (!isMissingPathError(error) || parent === current) return null;
        current = parent;
      }
    }
  }

  /** The real folders of the upload root with their age; empty when there is none. */
  async folders(root: string): Promise<Array<{ name: string; modifiedAt: Date }>> {
    let names: string[];
    try {
      names = await readdir(root);
    } catch (error: unknown) {
      if (isMissingPathError(error)) return [];
      throw error;
    }
    const found: Array<{ name: string; modifiedAt: Date }> = [];
    for (const name of names) {
      const stats = await lstat(join(root, name)).catch(() => null);
      if (stats?.isDirectory() === true) found.push({ name, modifiedAt: stats.mtime });
    }
    return found;
  }
}
