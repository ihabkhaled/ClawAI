import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { HIGHLIGHT_PARTIAL_FILE_MARKER } from '../../contracts/constants/highlight-storage.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type {
  HighlightSheetFile,
  HighlightSheetLayout,
} from '../../contracts/types/highlight-media.types';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import {
  HIGHLIGHT_SHEET_INDEX_DIGITS,
  HIGHLIGHT_SHEET_NAME_PREFIX,
} from '../constants/highlight-ffmpeg.constants';
import {
  highlightSheetCount,
  highlightSheetFile,
  highlightSheetName,
} from '../utilities/highlight-media-check.utility';
import { highlightPartialPath } from '../utilities/highlight-media-path.utility';

/**
 * The files of one sheet pass. ffmpeg writes `sheet-<index>.jpg.part-<generation>`; only after it
 * succeeded is each renamed to `sheet-<index>.jpg`.
 */
@Injectable()
export class HighlightSheetManager {
  constructor(private readonly files: HighlightMediaFilesAdapter) {}

  async write(
    directory: string,
    generation: number,
    layout: HighlightSheetLayout,
    range: { startMs: number; endMs: number },
    run: (outputPattern: string) => Promise<void>,
  ): Promise<HighlightSheetFile[]> {
    await this.removeSheets(directory);
    const pattern = join(
      directory,
      `${HIGHLIGHT_SHEET_NAME_PREFIX}%0${String(HIGHLIGHT_SHEET_INDEX_DIGITS)}d.jpg`,
    );
    try {
      await run(highlightPartialPath(pattern, generation));
      return await this.finish(directory, generation, layout, range);
    } catch (error: unknown) {
      await this.removeSheets(directory);
      throw error;
    }
  }

  /** Renames the sheets of this pass, in order, until the first missing index. */
  private async finish(
    directory: string,
    generation: number,
    layout: HighlightSheetLayout,
    range: { startMs: number; endMs: number },
  ): Promise<HighlightSheetFile[]> {
    // One more than the layout predicts: the sampler may round a last frame into a new sheet.
    const most = highlightSheetCount(layout, range.endMs - range.startMs) + 1;
    const sheets: HighlightSheetFile[] = [];
    for (let index = 0; index < most; index += 1) {
      const path = join(directory, highlightSheetName(index));
      const partial = highlightPartialPath(path, generation);
      if ((await this.files.fileBytes(partial)) === null) break;
      await this.files.rename(partial, path);
      const sheet = highlightSheetFile(index, path, layout, range);
      // A sheet that starts at the end of the range holds nothing of it.
      if (sheet.startMs < sheet.endMs) sheets.push(sheet);
      else await this.files.removeFile(path);
    }
    if (sheets.length === 0) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    }
    return sheets;
  }

  /** Sheets and half sheets of an earlier pass in this folder. */
  private async removeSheets(directory: string): Promise<void> {
    for (const name of await this.files.listNames(directory)) {
      const sheet =
        name.startsWith(HIGHLIGHT_SHEET_NAME_PREFIX) &&
        (name.endsWith('.jpg') || name.includes(`.jpg${HIGHLIGHT_PARTIAL_FILE_MARKER}`));
      if (sheet) await this.files.removeFile(join(directory, name));
    }
  }
}
