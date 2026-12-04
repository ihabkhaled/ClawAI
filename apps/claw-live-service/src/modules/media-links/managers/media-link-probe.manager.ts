import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { type MediaLinkCaptionCue, MediaLinkFailureCode } from '@claw/shared-types';

import { LiveScanRefusalReason } from '../../file-scan/enums/live-scan-refusal-reason.enum';
import { LiveScanRefusalError } from '../../file-scan/errors/live-scan-refusal.error';
import { LiveMediaGuardService } from '../../file-scan/services/live-media-guard.service';
import { HIGHLIGHT_PROBE_MAX_WIRE_BYTES } from '../../highlights/media/constants/highlight-ytdlp.constants';
import { highlightYtdlpVariants } from '../../highlights/media/utilities/highlight-download.utility';
import type { HighlightIdentifiedSource } from '../../highlights/media/types/highlight-media-module.types';
import { MEDIA_LINK_CAPTION_MAX_BYTES } from '../constants/media-link.constants';
import {
  MEDIA_LINK_CAPTIONS_ATTEMPTS,
  MEDIA_LINK_CAPTIONS_TIMEOUT_MS,
} from '../constants/media-link-timing.constants';
import {
  MEDIA_LINK_CAPTION_FILE_PATTERN,
  MEDIA_LINK_OTHER_CAPTION_FILE_PATTERN,
  MEDIA_LINK_PROBE_MAX_OUTPUT_BYTES,
  MEDIA_LINK_TOOL_MAX_OUTPUT_BYTES,
} from '../constants/media-link-ytdlp.constants';
import { MediaLinkError } from '../errors/media-link.error';
import type { MediaLinkCaptionTrack, MediaLinkProbe } from '../types/media-link.types';
import { beforeAbort } from '../utilities/media-link-abort.utility';
import { mediaLinkCaptionArgs, mediaLinkProbeArgs } from '../utilities/media-link-args.utility';
import { parseMediaLinkCaptions } from '../utilities/media-link-captions.utility';
import { classifyMediaLinkFailure, mediaLinkCodeOf } from '../utilities/media-link-failure.utility';
import {
  mediaLinkImageUrl,
  parseMediaLinkInfo,
  readMediaLinkFacts,
} from '../utilities/media-link-info.utility';
import { MediaLinkToolManager } from './media-link-tool.manager';

/** Reads what a link says about itself: metadata and captions, never the media. */
@Injectable()
export class MediaLinkProbeManager {
  private readonly logger = new Logger(MediaLinkProbeManager.name);

  constructor(
    private readonly tool: MediaLinkToolManager,
    private readonly guard: LiveMediaGuardService,
  ) {}

  /**
   * YouTube's other player clients are tried when it blocks the first, as Highlight Studio does.
   * No cookie, account or token is ever added.
   */
  async probe(
    source: HighlightIdentifiedSource,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<MediaLinkProbe> {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    const variants = highlightYtdlpVariants(source.watchUrl);
    let failure: unknown = new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
    for (const variant of variants) {
      try {
        return await this.attempt(source.watchUrl, variant, timeoutMs, deadline);
      } catch (error: unknown) {
        failure = error;
        if (mediaLinkCodeOf(error) !== MediaLinkFailureCode.BLOCKED_BY_PLATFORM) break;
      }
    }
    throw failure;
  }

  /**
   * The cues of one listed track, written into `directory`. Empty means the track holds nothing this
   * service can read at all. A track that could not be read (too slow, refused, no verdict) THROWS:
   * "no captions" lets chat pay for a download, so it is never said for a failure.
   */
  async captions(
    probe: MediaLinkProbe,
    watchUrl: string,
    track: MediaLinkCaptionTrack,
    directory: string,
    signal: AbortSignal,
  ): Promise<MediaLinkCaptionCue[]> {
    try {
      const infoPath = join(directory, 'info.json');
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- this run's own temp directory
      await writeFile(infoPath, probe.raw, 'utf8');
      const args = mediaLinkCaptionArgs({ infoPath, directory, track });
      const file = await this.downloadCaptions(watchUrl, args, directory, signal);
      return file === null ? [] : await this.read(join(directory, file), signal);
    } catch (error: unknown) {
      const code = this.captionCodeOf(error);
      this.logger.warn(`captions could not be read (${code})`);
      throw new MediaLinkError(code);
    }
  }

  /** One retry for a slow or empty run, while the request still has time. */
  private async downloadCaptions(
    watchUrl: string,
    args: readonly string[],
    directory: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.captionRun(watchUrl, args, directory, signal);
      } catch (error: unknown) {
        const code = mediaLinkCodeOf(error);
        const again =
          code === MediaLinkFailureCode.TIMEOUT || code === MediaLinkFailureCode.UNAVAILABLE;
        if (!again || signal.aborted || attempt >= MEDIA_LINK_CAPTIONS_ATTEMPTS) throw error;
      }
    }
  }

  /** The written VTT or SRT file's name; null when the track came only in another format. */
  private async captionRun(
    watchUrl: string,
    args: readonly string[],
    directory: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    const result = await this.tool.run({
      args,
      maxWireBytes: HIGHLIGHT_PROBE_MAX_WIRE_BYTES,
      timeoutMs: MEDIA_LINK_CAPTIONS_TIMEOUT_MS,
      maxOutputBytes: MEDIA_LINK_TOOL_MAX_OUTPUT_BYTES,
      signal,
    });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this run's own temp directory
    const entries = await readdir(directory, { withFileTypes: true });
    const names = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    const file = names.find((name) => MEDIA_LINK_CAPTION_FILE_PATTERN.test(name));
    if (file !== undefined) return file;
    if (result.exitCode !== 0) {
      throw new MediaLinkError(classifyMediaLinkFailure(watchUrl, result.lines));
    }
    if (names.some((name) => MEDIA_LINK_OTHER_CAPTION_FILE_PATTERN.test(name))) return null;
    throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
  }

  private captionCodeOf(error: unknown): MediaLinkFailureCode {
    if (!(error instanceof LiveScanRefusalError)) return mediaLinkCodeOf(error);
    return error.reason === LiveScanRefusalReason.UNAVAILABLE
      ? MediaLinkFailureCode.UNAVAILABLE
      : MediaLinkFailureCode.UNSAFE_FILE;
  }

  private async attempt(
    watchUrl: string,
    variant: readonly string[],
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<MediaLinkProbe> {
    const result = await this.tool.run({
      args: mediaLinkProbeArgs(watchUrl, variant),
      maxWireBytes: HIGHLIGHT_PROBE_MAX_WIRE_BYTES,
      timeoutMs,
      maxOutputBytes: MEDIA_LINK_PROBE_MAX_OUTPUT_BYTES,
      signal,
    });
    const info = result.exitCode === 0 ? parseMediaLinkInfo(result.stdout) : null;
    if (info === null) throw new MediaLinkError(classifyMediaLinkFailure(watchUrl, result.lines));
    const facts = readMediaLinkFacts(watchUrl, info, result.lines);
    const imageUrl = facts.durationSeconds === null ? mediaLinkImageUrl(info) : null;
    return { facts, info, raw: result.stdout, imageUrl, variant };
  }

  /** Rule 73: scanned before it is parsed. A refusal or no verdict reads nothing. */
  private async read(path: string, signal: AbortSignal): Promise<MediaLinkCaptionCue[]> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a regular file of this run's own temp directory
    const bytes = await readFile(path);
    const text = bytes.subarray(0, MEDIA_LINK_CAPTION_MAX_BYTES);
    await beforeAbort(this.guard.assertCaptionBytes(text), signal);
    return parseMediaLinkCaptions(text.toString('utf8'));
  }
}
