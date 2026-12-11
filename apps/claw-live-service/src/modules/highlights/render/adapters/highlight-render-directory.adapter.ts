import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { HIGHLIGHT_PARTIAL_FILE_MARKER } from '../../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_RENDER_DIRECTORY_PREFIX } from '../constants/highlight-render.constants';
import type { HighlightRenderDirectory } from '../types/highlight-render.types';

/**
 * The only file-system access of render: one directory per rendition and lease generation under the
 * job's work directory. Every name is a fixed one of this package; the job directory comes from the
 * media workspace and the rendition id is a database id.
 */
@Injectable()
export class HighlightRenderDirectoryAdapter {
  /** An empty directory: what an earlier attempt of this generation left is removed first. */
  async create(
    jobDirectory: string,
    renditionId: string,
    generation: number,
  ): Promise<HighlightRenderDirectory> {
    const path = join(
      jobDirectory,
      `${HIGHLIGHT_RENDER_DIRECTORY_PREFIX}${renditionId}-g${String(generation)}`,
    );
    await rm(path, { recursive: true, force: true });
    await mkdir(path, { recursive: true });
    return { path, generation };
  }

  /** The final path of a fixed file name. */
  finalPath(directory: HighlightRenderDirectory, fileName: string): string {
    return join(directory.path, fileName);
  }

  /** `<name>.part-<generation>`: where a file is written until it is complete. */
  partialPath(directory: HighlightRenderDirectory, fileName: string): string {
    return `${this.finalPath(directory, fileName)}${HIGHLIGHT_PARTIAL_FILE_MARKER}${String(directory.generation)}`;
  }

  /** Renames the partial file to its final name (atomic) and returns that path. */
  async commit(directory: HighlightRenderDirectory, fileName: string): Promise<string> {
    const path = this.finalPath(directory, fileName);
    await rename(this.partialPath(directory, fileName), path);
    return path;
  }

  /** A small file ffmpeg just wrote under its partial name. */
  readPartial(directory: HighlightRenderDirectory, fileName: string): Promise<Buffer> {
    return readFile(this.partialPath(directory, fileName));
  }

  async partialBytes(directory: HighlightRenderDirectory, fileName: string): Promise<number> {
    const { size } = await stat(this.partialPath(directory, fileName));
    return size;
  }

  /** A text file this service wrote itself, complete in one step. */
  async writeText(
    directory: HighlightRenderDirectory,
    fileName: string,
    content: string,
  ): Promise<string> {
    await writeFile(this.partialPath(directory, fileName), content, 'utf8');
    return this.commit(directory, fileName);
  }

  async remove(directory: HighlightRenderDirectory): Promise<void> {
    await rm(directory.path, { recursive: true, force: true });
  }
}
