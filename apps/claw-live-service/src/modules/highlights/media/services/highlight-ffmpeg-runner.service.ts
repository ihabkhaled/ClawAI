import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import type { BoundedProcessResult } from '../../../../common/utilities/process.types';
import {
  BoundedProcessError,
  runBoundedProcess,
} from '../../../../common/utilities/process.utility';
import { FFMPEG_BINARY, FFPROBE_BINARY } from '../../../processing/constants/processing.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import {
  HIGHLIGHT_DECODE_MAX_OUTPUT_BYTES,
  HIGHLIGHT_FFMPEG_DEFAULT_THREADS,
  HIGHLIGHT_FFPROBE_MAX_OUTPUT_BYTES,
  HIGHLIGHT_FFPROBE_TIMEOUT_MS,
} from '../constants/highlight-ffmpeg.constants';
import type { HighlightFfmpegRun } from '../types/highlight-media-module.types';
import { highlightProcessError } from '../utilities/highlight-process-error.utility';

/**
 * The one place Highlight Studio starts ffmpeg and ffprobe: argv only, bounded in time and output,
 * abortable (the whole process group dies). A failed run is a HighlightError with no tool text.
 */
@Injectable()
export class HighlightFfmpegRunnerService {
  private readonly logger = new Logger(HighlightFfmpegRunnerService.name);

  constructor(
    @Optional()
    @Inject(HIGHLIGHT_POLICY_PORT)
    private readonly policy?: HighlightPolicyPort,
  ) {}

  /** The active policy's thread count; the default when it cannot be read. */
  async threads(): Promise<number> {
    const active = await this.policy?.active().catch(() => null);
    return active?.config.ffmpegThreads ?? HIGHLIGHT_FFMPEG_DEFAULT_THREADS;
  }

  /** ffprobe's stdout. */
  async probe(args: readonly string[], signal: AbortSignal): Promise<string> {
    const result = await this.run(FFPROBE_BINARY, {
      args,
      signal,
      timeoutMs: HIGHLIGHT_FFPROBE_TIMEOUT_MS,
    });
    return result.stdout.toString('utf8');
  }

  async ffmpeg(request: HighlightFfmpegRun): Promise<void> {
    await this.run(FFMPEG_BINARY, request);
  }

  private async run(binary: string, request: HighlightFfmpegRun): Promise<BoundedProcessResult> {
    let result: BoundedProcessResult;
    try {
      result = await runBoundedProcess(binary, request.args, {
        timeoutMs: request.timeoutMs,
        maxOutputBytes:
          binary === FFPROBE_BINARY
            ? HIGHLIGHT_FFPROBE_MAX_OUTPUT_BYTES
            : HIGHLIGHT_DECODE_MAX_OUTPUT_BYTES,
        signal: request.signal,
        stallTimeoutMs: request.stallTimeoutMs,
        onStderrLine: request.onStderrLine,
      });
    } catch (error: unknown) {
      throw error instanceof BoundedProcessError ? highlightProcessError(error) : error;
    }
    if (result.exitCode !== 0) {
      this.logger.warn(`${binary} failed: exit=${String(result.exitCode)}`);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    }
    return result;
  }
}
