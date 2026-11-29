import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import type { BoundedProcessResult } from '../../../../common/utilities/process.types';
import {
  BoundedProcessError,
  runBoundedProcess,
} from '../../../../common/utilities/process.utility';
import { YTDLP_BINARY } from '../../../sources/constants/server-pull.constants';
import { EgressRefusal } from '../../../sources/enums/egress-refusal.enum';
import { EgressProxyService } from '../../../sources/services/egress-proxy.service';
import type { EgressProxySession } from '../../../sources/types/egress.types';
import { logSafeUrl } from '../../../sources/utilities/log-redaction.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_PROBE_MAX_HEIGHT,
  HIGHLIGHT_PROBE_MAX_WIRE_BYTES,
  HIGHLIGHT_PROBE_TIMEOUT_MS,
  HIGHLIGHT_YTDLP_MAX_OUTPUT_BYTES,
} from '../constants/highlight-ytdlp.constants';
import type { HighlightProbeFacts } from '../types/highlight-media-module.types';
import {
  highlightProbeArgs,
  highlightYtdlpVariants,
} from '../utilities/highlight-download.utility';
import { parseHighlightProbeOutput } from '../utilities/highlight-probe-parse.utility';
import { highlightProcessError } from '../utilities/highlight-process-error.utility';
import {
  highlightYtdlpErrorCode,
  isHighlightYoutubeBlock,
  keepHighlightErrorLine,
} from '../utilities/highlight-ytdlp-error.utility';

/**
 * Asks yt-dlp what a canonical watch URL is, downloading nothing, behind the egress guard. All
 * player clients share one 45 second limit.
 */
@Injectable()
export class HighlightProbeRunnerManager {
  private readonly logger = new Logger(HighlightProbeRunnerManager.name);

  constructor(private readonly egress: EgressProxyService) {}

  /** The facts of a finished video no longer than `maxSeconds`; throws with the code otherwise. */
  async read(
    watchUrl: string,
    maxSeconds: number,
    signal?: AbortSignal,
  ): Promise<HighlightProbeFacts> {
    const proxy = await this.egress.openRun({ maxDownstreamBytes: HIGHLIGHT_PROBE_MAX_WIRE_BYTES });
    try {
      return await this.readThrough(proxy, watchUrl, maxSeconds, signal);
    } finally {
      await proxy.close();
    }
  }

  private async readThrough(
    proxy: EgressProxySession,
    watchUrl: string,
    maxSeconds: number,
    signal: AbortSignal | undefined,
  ): Promise<HighlightProbeFacts> {
    const deadline = Date.now() + HIGHLIGHT_PROBE_TIMEOUT_MS;
    const variants = highlightYtdlpVariants(watchUrl);
    let errorLines: string[] = [];
    for (const [index, variant] of variants.entries()) {
      const { result, errorLines: lines } = await this.run(
        highlightProbeArgs({
          proxyUrl: proxy.url,
          watchUrl,
          maxHeight: HIGHLIGHT_PROBE_MAX_HEIGHT,
          variant,
        }),
        Math.max(1, deadline - Date.now()),
        signal,
      );
      errorLines = lines;
      if (result.exitCode === 0) {
        const parsed = parseHighlightProbeOutput(result.stdout.toString('utf8'), maxSeconds);
        if (parsed.facts !== null) return parsed.facts;
        throw new HighlightError(parsed.errorCode);
      }
      if (index === variants.length - 1 || !isHighlightYoutubeBlock(watchUrl, errorLines)) break;
    }
    throw this.failure(proxy, watchUrl, errorLines);
  }

  private async run(
    args: readonly string[],
    timeoutMs: number,
    signal: AbortSignal | undefined,
  ): Promise<{ result: BoundedProcessResult; errorLines: string[] }> {
    let errorLines: string[] = [];
    try {
      const result = await runBoundedProcess(YTDLP_BINARY, args, {
        timeoutMs,
        maxOutputBytes: HIGHLIGHT_YTDLP_MAX_OUTPUT_BYTES,
        signal,
        onStderrLine: (line) => {
          errorLines = keepHighlightErrorLine(errorLines, line);
        },
      });
      return { result, errorLines };
    } catch (error: unknown) {
      throw error instanceof BoundedProcessError ? highlightProcessError(error) : error;
    }
  }

  /** The code only; yt-dlp's text echoes the link and is never logged. */
  private failure(
    proxy: EgressProxySession,
    watchUrl: string,
    errorLines: readonly string[],
  ): HighlightError {
    const inside = proxy.stats().refused[EgressRefusal.INTERNAL] > 0;
    const code = inside
      ? HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED
      : highlightYtdlpErrorCode(watchUrl, errorLines);
    this.logger.warn(
      `probe of ${logSafeUrl(watchUrl)} failed: ${code}${inside ? ' (egress guard refused an internal destination)' : ''}`,
    );
    return new HighlightError(code);
  }
}
