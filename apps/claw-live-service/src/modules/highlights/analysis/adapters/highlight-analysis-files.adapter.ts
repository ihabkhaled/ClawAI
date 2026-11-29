import { readFile, rm, stat } from 'node:fs/promises';

import { Injectable } from '@nestjs/common';

/**
 * The few file operations of this package. Every path comes from MediaWorkspacePort (a job
 * directory or an opened asset) plus a fixed name built from a unit number.
 */
@Injectable()
export class HighlightAnalysisFilesAdapter {
  /** The file, or null when it is missing or larger than `maxBytes`. The size is read first. */
  async readBounded(path: string, maxBytes: number): Promise<Buffer | null> {
    try {
      const { size } = await stat(path);
      return size > maxBytes ? null : await readFile(path);
    } catch {
      return null;
    }
  }

  async remove(path: string): Promise<void> {
    await rm(path, { force: true });
  }
}
