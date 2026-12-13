/* eslint-disable security/detect-non-literal-fs-filename -- paths come from the media path utility: volume root, fixed area, validated id, fixed names */
import type { WriteStream } from 'node:fs';
import { open } from 'node:fs/promises';

import { Injectable } from '@nestjs/common';

import {
  HIGHLIGHT_FETCH_NEW_FILE_FLAGS,
  HIGHLIGHT_FETCH_NEW_FILE_MODE,
} from '../constants/highlight-fetch.constants';

/**
 * The write side of a vendor-link download. A file is only ever created new: a path that already exists, a link
 * included, is refused instead of followed or truncated. Callers pass paths built by the media path utility.
 */
@Injectable()
export class HighlightFetchFileAdapter {
  /** A stream into a file that must not exist yet; it closes the file when it ends. */
  async openNew(path: string): Promise<WriteStream> {
    const handle = await open(path, HIGHLIGHT_FETCH_NEW_FILE_FLAGS, HIGHLIGHT_FETCH_NEW_FILE_MODE);
    return handle.createWriteStream({ autoClose: true });
  }

  /** An empty marker file that must not exist yet. */
  async createEmpty(path: string): Promise<void> {
    const handle = await open(path, HIGHLIGHT_FETCH_NEW_FILE_FLAGS, HIGHLIGHT_FETCH_NEW_FILE_MODE);
    await handle.close();
  }
}
