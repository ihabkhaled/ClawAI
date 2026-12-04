import { lstat, open } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { Injectable } from '@nestjs/common';
import { MediaLinkFailureCode } from '@claw/shared-types';

import { runBoundedProcess } from '../../../common/utilities/process.utility';
import { FILE_SCAN_HEAD_BYTES } from '../../file-scan/constants/file-scan.constants';
import { FileScanMediaClass } from '../../file-scan/enums/file-scan-media-class.enum';
import { LiveMediaGuardService } from '../../file-scan/services/live-media-guard.service';
import { liveMediaSniff } from '../../file-scan/utilities/live-media-sniff.utility';
import { MEDIA_LINK_MAX_FILE_BYTES } from '../constants/media-link.constants';
import { MEDIA_LINK_MERGE_TIMEOUT_MS } from '../constants/media-link-timing.constants';
import {
  MEDIA_LINK_AUDIO_EXTENSIONS,
  MEDIA_LINK_FFMPEG,
  MEDIA_LINK_MIME_BY_EXTENSION,
  MEDIA_LINK_TOOL_MAX_OUTPUT_BYTES,
} from '../constants/media-link-ytdlp.constants';
import { MediaLinkError } from '../errors/media-link.error';
import type { MediaLinkMedia } from '../types/media-link.types';
import { mediaLinkFfmpegArgs } from '../utilities/media-link-args.utility';
import { mediaLinkOutputExtension } from '../utilities/media-link-container.utility';
import { passMediaLinkScan } from '../utilities/media-link-scan.utility';

/**
 * Turns downloaded files into one storable file. Rule 73: EVERY file is scanned before any parser
 * (ffmpeg included) opens it; no verdict is a refusal.
 */
@Injectable()
export class MediaLinkAssembleManager {
  constructor(private readonly guard: LiveMediaGuardService) {}

  async assemble(
    files: readonly string[],
    directory: string,
    signal: AbortSignal,
  ): Promise<MediaLinkMedia> {
    await this.assertSize(files);
    for (const file of files) await this.scan(file, signal);
    const [first = ''] = files;
    const remux = files.length === 1 && (await this.needsRemux(first));
    if (files.length === 1 && !remux) return this.describe(first);
    const extension = remux ? 'mp4' : mediaLinkOutputExtension(files);
    const output = join(directory, `output.${extension}`);
    const result = await runBoundedProcess(MEDIA_LINK_FFMPEG, mediaLinkFfmpegArgs(files, output), {
      timeoutMs: MEDIA_LINK_MERGE_TIMEOUT_MS,
      maxOutputBytes: MEDIA_LINK_TOOL_MAX_OUTPUT_BYTES,
      signal,
    });
    if (result.exitCode !== 0) throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
    return this.describe(output);
  }

  /** Regular files only (a link is never followed), together within what file-service stores. */
  private async assertSize(files: readonly string[]): Promise<number> {
    let total = 0;
    for (const file of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- inside the run's own temp directory
      const stats = await lstat(file).catch(() => null);
      if (stats === null || !stats.isFile() || stats.size === 0) {
        throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
      }
      total += stats.size;
    }
    if (total > MEDIA_LINK_MAX_FILE_BYTES) {
      throw new MediaLinkError(MediaLinkFailureCode.TOO_LARGE);
    }
    return total;
  }

  private async scan(file: string, signal: AbortSignal): Promise<void> {
    const extension = extname(file).slice(1).toLowerCase();
    const mediaClass = MEDIA_LINK_AUDIO_EXTENSIONS.has(extension)
      ? FileScanMediaClass.AUDIO
      : FileScanMediaClass.VIDEO;
    await passMediaLinkScan(() => this.guard.assertMediaFile(file, mediaClass), signal);
  }

  /** MPEG-TS and FLV (HLS downloads) are not types file-service takes: re-wrapped as MP4. */
  private async needsRemux(file: string): Promise<boolean> {
    const head = Buffer.alloc(FILE_SCAN_HEAD_BYTES);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the scanned file of the run's own temp directory
    const handle = await open(file, 'r');
    try {
      const { bytesRead } = await handle.read(head, 0, head.length, 0);
      const container = liveMediaSniff(head.subarray(0, bytesRead));
      return container === 'MPEG_TS' || container === 'FLV';
    } finally {
      await handle.close();
    }
  }

  private async describe(path: string): Promise<MediaLinkMedia> {
    const bytes = await this.assertSize([path]);
    const extension = extname(path).slice(1).toLowerCase();
    const mimeType = MEDIA_LINK_MIME_BY_EXTENSION.get(extension);
    if (mimeType === undefined) throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
    return { path, extension, mimeType, bytes };
  }
}
