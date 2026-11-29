import { lstat, readdir, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { Inject, Injectable } from '@nestjs/common';

import {
  HIGHLIGHT_PARTIAL_FILE_MARKER,
  HIGHLIGHT_PATH_ID_PATTERN,
  HIGHLIGHT_WORK_DIRECTORY,
} from '../../contracts/constants/highlight-storage.constants';
import {
  HIGHLIGHT_PARTIAL_MAX_DEPTH,
  HIGHLIGHT_PARTIAL_MAX_ENTRIES,
  HIGHLIGHT_SWEEP_MAX_DIRECTORIES,
  HIGHLIGHT_VOLUME_ROOT,
} from '../constants/highlight-retention.constants';
import { isStalePartialName } from '../utilities/highlight-partial.utility';

/**
 * The only file-system access of retention. Paths are built from the volume root, a fixed area name
 * and a validated job id; links are never followed, and nothing outside a job directory is removed.
 * A missing volume or directory reads as empty (the API container has no work volume).
 */
@Injectable()
export class HighlightVolumeAdapter {
  constructor(@Inject(HIGHLIGHT_VOLUME_ROOT) private readonly root: string) {}

  /** The job directories of one area not changed since `before`. */
  async listJobDirectories(area: string, before: Date): Promise<string[]> {
    const areaPath = join(this.root, area);
    if (!(await this.isRealDirectory(areaPath))) return [];
    const entries = await readdir(areaPath, { withFileTypes: true });
    const names = entries
      .filter((entry) => entry.isDirectory() && HIGHLIGHT_PATH_ID_PATTERN.test(entry.name))
      .map((entry) => entry.name)
      .slice(0, HIGHLIGHT_SWEEP_MAX_DIRECTORIES);
    const old: string[] = [];
    for (const name of names) {
      const stats = await lstat(join(areaPath, name));
      if (stats.mtime.getTime() <= before.getTime()) old.push(name);
    }
    return old;
  }

  /** False when the id is not a path segment or there is no real directory to remove. */
  async removeJobDirectory(area: string, jobId: string): Promise<boolean> {
    if (!HIGHLIGHT_PATH_ID_PATTERN.test(jobId)) return false;
    const path = join(this.root, area, jobId);
    if (!(await this.isRealDirectory(path))) return false;
    // rm unlinks a link inside the tree; it never walks into its target.
    await rm(path, { recursive: true, force: true });
    return true;
  }

  /** Removes `*.part-<generation>` files an older lease generation left in a work directory. */
  async removeStalePartials(jobId: string, generation: number, before: Date): Promise<number> {
    if (!HIGHLIGHT_PATH_ID_PATTERN.test(jobId)) return 0;
    const pending = [{ path: join(this.root, HIGHLIGHT_WORK_DIRECTORY, jobId), depth: 0 }];
    let removed = 0;
    let seen = 0;
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (!(await this.isRealDirectory(next.path))) continue;
      for (const entry of await readdir(next.path, { withFileTypes: true })) {
        seen += 1;
        if (seen > HIGHLIGHT_PARTIAL_MAX_ENTRIES) return removed;
        const path = join(next.path, entry.name);
        if (entry.isDirectory() && next.depth < HIGHLIGHT_PARTIAL_MAX_DEPTH) {
          pending.push({ path, depth: next.depth + 1 });
        } else if (
          entry.isFile() &&
          entry.name.includes(HIGHLIGHT_PARTIAL_FILE_MARKER) &&
          isStalePartialName(entry.name, generation) &&
          (await lstat(path)).mtime.getTime() <= before.getTime()
        ) {
          await unlink(path);
          removed += 1;
        }
      }
    }
    return removed;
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
}
