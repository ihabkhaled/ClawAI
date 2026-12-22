/* eslint-disable security/detect-non-literal-fs-filename -- paths are the clip root plus a validated post id or stored asset path */
import { constants } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable } from '@nestjs/common';

import {
  HIGHLIGHT_CLIPS_DIRECTORY,
  HIGHLIGHT_PATH_ID_PATTERN,
} from '../../contracts/constants/highlight-storage.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type {
  HighlightByteRange,
  HighlightFileStream,
} from '../../contracts/types/highlight-clip-store.types';
import {
  HIGHLIGHT_CLIP_STORE_ROOT,
  HIGHLIGHT_STORE_FILE_NAME_PATTERN,
} from '../../delivery/constants/highlight-delivery.constants';
import {
  HIGHLIGHT_TIKTOK_HOLD_EXTENSION,
  HIGHLIGHT_TIKTOK_HOLDS_DIRECTORY,
} from '../constants/highlight-tiktok.constants';

/**
 * The bytes of a post that is still waiting, under the post's own name. A hard link: it costs no
 * disk while the clip file exists, and it survives the result wipe and a re-render of the clip
 * (both remove or replace the clip's name, never these bytes).
 */
@Injectable()
export class HighlightTiktokHoldAdapter {
  constructor(@Inject(HIGHLIGHT_CLIP_STORE_ROOT) private readonly root: string) {}

  /** False when there is no such clip file to keep. */
  async hold(postId: string, sourceRelativePath: string): Promise<boolean> {
    const source = this.source(sourceRelativePath);
    const target = this.target(postId);
    if (source === null || target === null || !(await this.isFile(source))) return false;
    await mkdir(this.directory(), { recursive: true });
    try {
      await link(source, target);
    } catch {
      // A volume without hard links: keep a copy instead.
      await copyFile(source, target, constants.COPYFILE_EXCL);
    }
    return true;
  }

  async openRange(postId: string, range: HighlightByteRange | null): Promise<HighlightFileStream> {
    const target = this.target(postId);
    if (target === null || !(await this.isFile(target))) throw this.missing();
    // O_NOFOLLOW (absent on Windows, which production never uses) closes the check-to-open gap.
    const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const stats = await handle.stat();
      const start = range?.start ?? 0;
      const end = Math.min(range?.end ?? stats.size - 1, stats.size - 1);
      if (start < 0 || start > end) throw this.missing();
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

  has(postId: string): Promise<boolean> {
    const target = this.target(postId);
    return target === null ? Promise.resolve(false) : this.isFile(target);
  }

  /** Idempotent: a file that is not there is released already. */
  async release(postId: string): Promise<void> {
    const target = this.target(postId);
    if (target !== null) await rm(target, { force: true });
  }

  /** The posts that have a file here. */
  async heldIds(): Promise<string[]> {
    const names = await readdir(this.directory()).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    });
    return names
      .filter((name) => name.endsWith(HIGHLIGHT_TIKTOK_HOLD_EXTENSION))
      .map((name) => name.slice(0, -HIGHLIGHT_TIKTOK_HOLD_EXTENSION.length))
      .filter((id) => HIGHLIGHT_PATH_ID_PATTERN.test(id));
  }

  private directory(): string {
    return join(this.root, HIGHLIGHT_CLIPS_DIRECTORY, HIGHLIGHT_TIKTOK_HOLDS_DIRECTORY);
  }

  private target(postId: string): string | null {
    return HIGHLIGHT_PATH_ID_PATTERN.test(postId)
      ? join(this.directory(), `${postId}${HIGHLIGHT_TIKTOK_HOLD_EXTENSION}`)
      : null;
  }

  /** `clips/<jobId>/<fileName>` as an absolute path, or null for any other shape. */
  private source(relativePath: string): string | null {
    const [area, jobId, fileName, extra] = relativePath.split('/', 4);
    return area === HIGHLIGHT_CLIPS_DIRECTORY &&
      extra === undefined &&
      jobId !== undefined &&
      fileName !== undefined &&
      HIGHLIGHT_PATH_ID_PATTERN.test(jobId) &&
      HIGHLIGHT_STORE_FILE_NAME_PATTERN.test(fileName)
      ? join(this.root, area, jobId, fileName)
      : null;
  }

  private async isFile(path: string): Promise<boolean> {
    try {
      // lstat: a link is never followed.
      return (await lstat(path)).isFile();
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private missing(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_ASSET_MISSING);
  }
}
