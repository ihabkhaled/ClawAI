import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import type { BoundedProcessResult } from '../../../../common/utilities/process.types';
import {
  BoundedProcessError,
  runBoundedProcess,
} from '../../../../common/utilities/process.utility';
import { YTDLP_BINARY } from '../../../sources/constants/server-pull.constants';
import { EgressRefusal } from '../../../sources/enums/egress-refusal.enum';
import { EgressProxyService } from '../../../sources/services/egress-proxy.service';
import type { EgressProxySession } from '../../../sources/types/egress.types';
import { logSafeUrl, ytdlpErrorCategory } from '../../../sources/utilities/log-redaction.utility';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { isHighlightYoutubeBlocked } from '../../contracts/utilities/highlight-youtube-download.utility';
import { HIGHLIGHT_PROBE_TOTAL_BUDGET_MS } from '../constants/highlight-probe-resilience.constants';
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
import { measureHighlightSeconds } from '../utilities/highlight-duration-measure.utility';
import { isHighlightMeasuredDurationUrl } from '../utilities/highlight-duration.utility';
import { parseHighlightProbeOutput } from '../utilities/highlight-probe-parse.utility';
import {
  highlightProbeRetryFits,
  highlightProbeRetryWaitMs,
  isHighlightProbeRetryable,
  waitForHighlightProbeRetry,
} from '../utilities/highlight-probe-retry.utility';
import { highlightProcessError } from '../utilities/highlight-process-error.utility';
import {
  highlightYtdlpErrorCode,
  isHighlightYoutubeBlock,
  keepHighlightErrorLine,
} from '../utilities/highlight-ytdlp-error.utility';

/**
 * Asks yt-dlp what a canonical watch URL is, downloading nothing, behind the egress guard. All
 * player clients of one attempt share one 45 second limit.
 *
 * Patient retry (2026-12-02): a timeout, or YouTube's server block (which comes and goes per address
 * and moment), is asked again at most twice, after jittered waits of about 4 s and 12 s, inside a
 * 55 s budget for the whole probe. Attempts of one probe never overlap, and the waits are never
 * shorter than the base values, so the request rate to the site only ever goes down. No cookie,
 * account, proxy or token is involved.
 */
@Injectable()
export class HighlightProbeRunnerManager {
  private readonly logger = new Logger(HighlightProbeRunnerManager.name);

  constructor(
    private readonly egress: EgressProxyService,
    @Optional()
    @Inject(HIGHLIGHT_POLICY_PORT)
    private readonly policy?: HighlightPolicyPort,
  ) {}

  /** The facts of a finished video no longer than `maxSeconds`; throws with the code otherwise. */
  async read(
    watchUrl: string,
    maxSeconds: number,
    signal?: AbortSignal,
  ): Promise<HighlightProbeFacts> {
    const blockYoutube = await isHighlightYoutubeBlocked(this.policy);
    const proxy = await this.egress.openRun({ maxDownstreamBytes: HIGHLIGHT_PROBE_MAX_WIRE_BYTES });
    try {
      return await this.readWithRetries(proxy, watchUrl, maxSeconds, blockYoutube, signal);
    } finally {
      await proxy.close();
    }
  }

  private async readWithRetries(
    proxy: EgressProxySession,
    watchUrl: string,
    maxSeconds: number,
    blockYoutube: boolean,
    signal: AbortSignal | undefined,
  ): Promise<HighlightProbeFacts> {
    const budgetEnd = Date.now() + HIGHLIGHT_PROBE_TOTAL_BUDGET_MS;
    for (let retry = 0; ; retry += 1) {
      try {
        return await this.readThrough(
          proxy,
          watchUrl,
          maxSeconds,
          blockYoutube,
          signal,
          Math.min(HIGHLIGHT_PROBE_TIMEOUT_MS, budgetEnd - Date.now()),
        );
      } catch (error: unknown) {
        const waitMs = highlightProbeRetryWaitMs(retry, Math.random);
        const again =
          error instanceof HighlightError &&
          waitMs !== null &&
          isHighlightProbeRetryable(watchUrl, error.code) &&
          highlightProbeRetryFits(budgetEnd - Date.now(), waitMs) &&
          signal?.aborted !== true;
        if (!again) throw error;
        this.logger.warn(
          `probe of ${logSafeUrl(watchUrl)} will be asked again in ${String(waitMs)} ms (retry ${String(retry + 1)})`,
        );
        if (!(await waitForHighlightProbeRetry(waitMs, signal))) {
          throw new BoundedProcessError('PROCESS_ABORTED');
        }
      }
    }
  }

  private async readThrough(
    proxy: EgressProxySession,
    watchUrl: string,
    maxSeconds: number,
    blockYoutube: boolean,
    signal: AbortSignal | undefined,
    attemptMs: number,
  ): Promise<HighlightProbeFacts> {
    const deadline = Date.now() + attemptMs;
    const variants = highlightYtdlpVariants(watchUrl);
    let errorLines: string[] = [];
    for (const [index, variant] of variants.entries()) {
      const { result, errorLines: lines } = await this.run(
        highlightProbeArgs({
          proxyUrl: proxy.url,
          watchUrl,
          maxHeight: HIGHLIGHT_PROBE_MAX_HEIGHT,
          variant,
          blockYoutube,
        }),
        Math.max(1, deadline - Date.now()),
        signal,
      );
      errorLines = lines;
      if (result.exitCode === 0) {
        const output = result.stdout.toString('utf8');
        return this.facts(proxy, watchUrl, output, maxSeconds, signal);
      }
      if (index === variants.length - 1 || !isHighlightYoutubeBlock(watchUrl, errorLines)) break;
    }
    throw this.failure(proxy, watchUrl, errorLines);
  }

  /** The facts of a probe line; a listed site with no length is measured first (ADR-273). */
  private async facts(
    proxy: EgressProxySession,
    watchUrl: string,
    output: string,
    maxSeconds: number,
    signal: AbortSignal | undefined,
  ): Promise<HighlightProbeFacts> {
    let parsed = parseHighlightProbeOutput(output, maxSeconds);
    if (parsed.needsDuration === true && isHighlightMeasuredDurationUrl(watchUrl)) {
      const asked = { proxyUrl: proxy.url, watchUrl, output, signal };
      const seconds = await measureHighlightSeconds(asked);
      if (seconds !== null) parsed = parseHighlightProbeOutput(output, maxSeconds, seconds);
    }
    if (parsed.facts !== null) return parsed.facts;
    throw new HighlightError(parsed.errorCode);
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
    const category = ytdlpErrorCategory(errorLines.join('\n'));
    this.logger.warn(
      `probe of ${logSafeUrl(watchUrl)} failed: ${code} (${category})${inside ? ' (egress guard refused an internal destination)' : ''}`,
    );
    return new HighlightError(code);
  }
}
