import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import type { BoundedProcessResult } from '../../../../common/utilities/process.types';
import {
  BoundedProcessError,
  runBoundedProcess,
} from '../../../../common/utilities/process.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_FFMPEG_BINARY,
  HIGHLIGHT_FFMPEG_MAX_STDOUT_BYTES,
} from '../constants/highlight-ffmpeg.constants';
import {
  HIGHLIGHT_LOUDNESS_TIMEOUT_MS,
  HIGHLIGHT_RENDER_STALL_TIMEOUT_MS,
  HIGHLIGHT_THUMBNAIL_TIMEOUT_MS,
} from '../constants/highlight-render.constants';
import type {
  HighlightFfmpegRunOptions,
  HighlightFocusArgsInput,
  HighlightLoudnessArgsInput,
  HighlightLoudnessMeasurement,
  HighlightThumbnailArgsInput,
  HighlightVideoArgsInput,
} from '../types/highlight-render.types';
import {
  highlightFocusArgs,
  highlightLoudnessArgs,
  highlightThumbnailArgs,
  highlightVideoArgs,
} from '../utilities/highlight-ffmpeg-args.utility';
import {
  highlightLoudnessMeasurement,
  highlightProgressFraction,
} from '../utilities/highlight-ffmpeg-output.utility';
import { highlightRenderTimeoutMs } from '../utilities/highlight-render-geometry.utility';

/**
 * Render's only door to ffmpeg: always the bounded wrapper (argument array, no shell, minimal
 * environment, timeout, output cap, abort kills the process group). ffmpeg's stderr can echo text
 * from a hostile source, so it is parsed for two things only and never logged.
 */
@Injectable()
export class HighlightFfmpegManager {
  private readonly logger = new Logger(HighlightFfmpegManager.name);

  /** The first loudness pass, or null when it cannot be measured (silence, a decode error). */
  async measureLoudness(
    input: HighlightLoudnessArgsInput,
    signal: AbortSignal,
  ): Promise<HighlightLoudnessMeasurement | null> {
    try {
      const result = await this.run(highlightLoudnessArgs(input), {
        timeoutMs: HIGHLIGHT_LOUDNESS_TIMEOUT_MS,
        signal,
      });
      return highlightLoudnessMeasurement(result.stderrTail);
    } catch (error: unknown) {
      signal.throwIfAborted();
      if (error instanceof HighlightError) return null;
      throw error;
    }
  }

  async encodeVideo(
    input: HighlightVideoArgsInput,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<void> {
    const { durationMs } = input.cut;
    await this.run(highlightVideoArgs(input), {
      timeoutMs: highlightRenderTimeoutMs(durationMs),
      stallTimeoutMs: HIGHLIGHT_RENDER_STALL_TIMEOUT_MS,
      signal,
      onStderrLine: (line) => {
        const fraction = highlightProgressFraction(line, durationMs);
        if (fraction !== null) progress(fraction);
      },
    });
  }

  /** The sample frames the crop position is read from. */
  async writeFocusFrames(input: HighlightFocusArgsInput, signal: AbortSignal): Promise<void> {
    await this.run(highlightFocusArgs(input), {
      timeoutMs: HIGHLIGHT_THUMBNAIL_TIMEOUT_MS,
      signal,
    });
  }

  async writeThumbnail(input: HighlightThumbnailArgsInput, signal: AbortSignal): Promise<void> {
    await this.run(highlightThumbnailArgs(input), {
      timeoutMs: HIGHLIGHT_THUMBNAIL_TIMEOUT_MS,
      signal,
    });
  }

  /** Throws HighlightError(HIGHLIGHT_RENDER_FAILED); an abort is rethrown as it is. */
  private async run(
    args: readonly string[],
    options: HighlightFfmpegRunOptions,
  ): Promise<BoundedProcessResult> {
    let result: BoundedProcessResult;
    try {
      result = await runBoundedProcess(HIGHLIGHT_FFMPEG_BINARY, args, {
        ...options,
        maxOutputBytes: HIGHLIGHT_FFMPEG_MAX_STDOUT_BYTES,
      });
    } catch (error: unknown) {
      options.signal.throwIfAborted();
      if (!(error instanceof BoundedProcessError)) throw error;
      this.logger.warn(`ffmpeg failed code=${error.code}`);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    }
    if (result.exitCode !== 0) {
      this.logger.warn(`ffmpeg failed exitCode=${String(result.exitCode)}`);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RENDER_FAILED);
    }
    return result;
  }
}
