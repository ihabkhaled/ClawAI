import { resolve, sep } from 'node:path';

import { Injectable } from '@nestjs/common';
import { MediaLinkFailureCode } from '@claw/shared-types';

import { highlightWireCap } from '../../highlights/media/utilities/highlight-download.utility';
import type { HighlightIdentifiedSource } from '../../highlights/media/types/highlight-media-module.types';
import { MEDIA_LINK_MAX_FILE_BYTES } from '../constants/media-link.constants';
import { MEDIA_LINK_DOWNLOAD_TIMEOUT_MS } from '../constants/media-link-timing.constants';
import {
  MEDIA_LINK_MAX_FILES,
  MEDIA_LINK_TOOL_MAX_OUTPUT_BYTES,
} from '../constants/media-link-ytdlp.constants';
import { MediaLinkError } from '../errors/media-link.error';
import { mediaLinkDownloadArgs } from '../utilities/media-link-args.utility';
import { classifyMediaLinkFailure } from '../utilities/media-link-failure.utility';
import { MediaLinkToolManager } from './media-link-tool.manager';

/** Downloads one probed video into the run's directory. The files are not trusted yet. */
@Injectable()
export class MediaLinkDownloadManager {
  constructor(private readonly tool: MediaLinkToolManager) {}

  /** One file, or picture then sound; only paths yt-dlp printed that lie inside `directory`. */
  async download(request: {
    source: HighlightIdentifiedSource;
    variant: readonly string[];
    directory: string;
    maxSeconds: number;
    signal: AbortSignal;
    blockYoutube: boolean;
  }): Promise<string[]> {
    const { watchUrl } = request.source;
    const result = await this.tool.run({
      args: mediaLinkDownloadArgs({ ...request, watchUrl }),
      maxWireBytes: highlightWireCap(BigInt(MEDIA_LINK_MAX_FILE_BYTES)),
      timeoutMs: MEDIA_LINK_DOWNLOAD_TIMEOUT_MS,
      maxOutputBytes: MEDIA_LINK_TOOL_MAX_OUTPUT_BYTES,
      signal: request.signal,
    });
    if (result.exitCode !== 0) {
      throw new MediaLinkError(classifyMediaLinkFailure(watchUrl, result.lines));
    }
    const printed = result.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    // `--max-filesize` skips a file silently and exits 0; length and live were checked before.
    if (printed.length === 0) throw new MediaLinkError(MediaLinkFailureCode.TOO_LARGE);
    const files = [...new Set(printed.map((line) => resolve(line)))];
    const root = `${resolve(request.directory)}${sep}`;
    if (files.length > MEDIA_LINK_MAX_FILES || !files.every((file) => file.startsWith(root))) {
      throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
    }
    return files;
  }
}
