import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

import { Injectable } from '@nestjs/common';

import {
  HIGHLIGHT_UPLOAD_MISSING_PATH_CODES,
  HIGHLIGHT_UPLOAD_NO_LINKS,
  HIGHLIGHT_UPLOAD_SNIFF_BYTES,
} from '../constants/highlight-upload-check.constants';

/**
 * The check's only file access, and it only reads: the uploads volume is mounted read-only in the worker,
 * nothing here opens a file for writing, and no link is ever followed.
 */
@Injectable()
export class HighlightUploadCheckFilesAdapter {
  /** The size of a regular file; null when it is missing, a link or not a file. */
  async fileBytes(path: string): Promise<bigint | null> {
    try {
      const stats = await lstat(path);
      return stats.isFile() ? BigInt(stats.size) : null;
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        'code' in error &&
        HIGHLIGHT_UPLOAD_MISSING_PATH_CODES.has(String(error.code))
      )
        return null;
      throw error;
    }
  }

  /** The first bytes of the file (fewer for a shorter file): 16 for an upload, more where a caller asks. */
  async head(path: string, length: number = HIGHLIGHT_UPLOAD_SNIFF_BYTES): Promise<Buffer> {
    const handle = await open(path, constants.O_RDONLY | HIGHLIGHT_UPLOAD_NO_LINKS);
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  /** sha256 of the whole file, streamed; used only where the scan itself (which hashes) is skipped. */
  async sha256(path: string, signal: AbortSignal): Promise<string> {
    const handle = await open(path, constants.O_RDONLY | HIGHLIGHT_UPLOAD_NO_LINKS);
    try {
      const hash = createHash('sha256');
      const buffer = Buffer.allocUnsafe(1024 * 1024);
      for (;;) {
        signal.throwIfAborted();
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) break;
        hash.update(buffer.subarray(0, bytesRead));
      }
      return hash.digest('hex');
    } finally {
      await handle.close();
    }
  }
}
