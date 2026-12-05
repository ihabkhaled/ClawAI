import { basename, join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import {
  BoundedProcessError,
  runBoundedProcess,
} from '../../../../common/utilities/process.utility';
import { YTDLP_BINARY } from '../../../sources/constants/server-pull.constants';
import { EgressRefusal } from '../../../sources/enums/egress-refusal.enum';
import { EgressProxyService } from '../../../sources/services/egress-proxy.service';
import type { EgressProxySession } from '../../../sources/types/egress.types';
import { logSafeUrl } from '../../../sources/utilities/log-redaction.utility';
import { recordedFilePath } from '../../../sources/utilities/recorded-video.utility';
import { HIGHLIGHT_PARTIAL_FILE_MARKER } from '../../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightDownloadRequest } from '../../contracts/types/highlight-media.types';
import { isHighlightYoutubeBlocked } from '../../contracts/utilities/highlight-youtube-download.utility';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import {
  HIGHLIGHT_DOWNLOAD_DIRECTORY_NAME,
  HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS,
  HIGHLIGHT_SOURCE_EXTENSIONS,
  HIGHLIGHT_SOURCE_FILE_STEM,
  HIGHLIGHT_YTDLP_MAX_OUTPUT_BYTES,
} from '../constants/highlight-ytdlp.constants';
import type { HighlightDownloadAttempt } from '../types/highlight-media-module.types';
import {
  highlightDownloadArgs,
  highlightWireCap,
  highlightYtdlpVariants,
} from '../utilities/highlight-download.utility';
import {
  highlightPartialPath,
  highlightPathInside,
} from '../utilities/highlight-media-path.utility';
import { highlightProcessError } from '../utilities/highlight-process-error.utility';
import { isHighlightWatchUrl } from '../utilities/highlight-source-url.utility';
import {
  highlightYtdlpErrorCode,
  isHighlightYoutubeBlock,
  keepHighlightErrorLine,
} from '../utilities/highlight-ytdlp-error.utility';
import { HighlightDownloadWatchdogManager } from './highlight-download-watchdog.manager';

/**
 * Downloads one source with yt-dlp: argv only, the canonical URL only, no generic extractor, the
 * egress guard as the only route, at most 60 minutes, watched for size, free space and stalls. The
 * work happens in `download.part-<generation>/`; only a finished file is moved out, to
 * `source.<ext>`. Nothing of yt-dlp's text is logged.
 */
@Injectable()
export class HighlightDownloadManager {
  private readonly logger = new Logger(HighlightDownloadManager.name);

  constructor(
    private readonly files: HighlightMediaFilesAdapter,
    private readonly egress: EgressProxyService,
    private readonly watchdog: HighlightDownloadWatchdogManager,
    @Optional()
    @Inject(HIGHLIGHT_POLICY_PORT)
    private readonly policy?: HighlightPolicyPort,
  ) {}

  /** The finished file's path. The caller has already checked `targetDirectory`. */
  async download(
    request: HighlightDownloadRequest,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<string> {
    if (!isHighlightWatchUrl(request.watchUrl)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    const working = highlightPartialPath(
      join(request.targetDirectory, HIGHLIGHT_DOWNLOAD_DIRECTORY_NAME),
      request.generation,
    );
    await this.removeWorkFolders(request.targetDirectory);
    const deadline = Date.now() + Math.min(request.timeoutMs, HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS);
    try {
      const attempt = await this.tryClients(request, working, deadline, signal, onProgress);
      return await this.keep(request, attempt);
    } finally {
      // The child has exited by now (the wrapper waits for it), so nothing writes here any more.
      await this.files.removeTree(working);
    }
  }

  /** YouTube's other player clients are tried only after a server block; each starts empty. */
  private async tryClients(
    request: HighlightDownloadRequest,
    working: string,
    deadline: number,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<HighlightDownloadAttempt> {
    const variants = highlightYtdlpVariants(request.watchUrl);
    let reached = 0;
    const report = (fraction: number): void => {
      reached = Math.max(reached, fraction);
      onProgress(reached);
    };
    for (const [index, variant] of variants.entries()) {
      await this.files.removeTree(working);
      await this.files.ensureDirectory(working);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT);
      const attempt = await this.attempt(request, working, variant, remaining, signal, report);
      if (attempt.exitCode === 0 && attempt.file !== null) return attempt;
      const retry =
        index < variants.length - 1 &&
        isHighlightYoutubeBlock(request.watchUrl, attempt.errorLines);
      if (!retry) throw this.failure(request, attempt);
    }
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
  }

  /** One yt-dlp run behind its own egress guard. */
  private async attempt(
    request: HighlightDownloadRequest,
    working: string,
    variant: readonly string[],
    timeoutMs: number,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<HighlightDownloadAttempt> {
    const stop = new AbortController();
    const blockYoutube = await isHighlightYoutubeBlocked(this.policy);
    const proxy = await this.egress.openRun({
      maxDownstreamBytes: highlightWireCap(request.maxBytes),
      onOverflow: () =>
        stop.abort(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE)),
    });
    const watch = await this.watchdog.start({
      directory: working,
      maxBytes: request.maxBytes,
      proxy,
      policy: this.policy,
      stop,
      onProgress,
    });
    let errorLines: string[] = [];
    try {
      const result = await runBoundedProcess(
        YTDLP_BINARY,
        highlightDownloadArgs({
          ...request,
          directory: working,
          proxyUrl: proxy.url,
          variant,
          blockYoutube,
        }),
        {
          timeoutMs,
          maxOutputBytes: HIGHLIGHT_YTDLP_MAX_OUTPUT_BYTES,
          signal: AbortSignal.any([signal, stop.signal]),
          onStderrLine: (line) => {
            errorLines = keepHighlightErrorLine(errorLines, line);
          },
        },
      );
      stop.signal.throwIfAborted();
      const file = recordedFilePath(result.stdout.toString('utf8'), working);
      return this.outcome(working, file, result.exitCode, errorLines, proxy);
    } catch (error: unknown) {
      // The watchdog's own reason wins over the abort it caused.
      if (stop.signal.aborted && !signal.aborted) throw stop.signal.reason;
      throw error instanceof BoundedProcessError ? highlightProcessError(error) : error;
    } finally {
      watch();
      await proxy.close();
    }
  }

  private outcome(
    directory: string,
    file: string | null,
    exitCode: number | null,
    errorLines: readonly string[],
    proxy: EgressProxySession,
  ): HighlightDownloadAttempt {
    const stats = proxy.stats();
    if (stats.overflowed) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    }
    const refusedInside = stats.refused[EgressRefusal.INTERNAL] > 0;
    return { directory, file, exitCode, errorLines, refusedInside };
  }

  /** A run that tried to reach inside our network is an unsupported source, and is said so. */
  private failure(
    request: HighlightDownloadRequest,
    attempt: HighlightDownloadAttempt,
  ): HighlightError {
    if (attempt.refusedInside) {
      this.logger.warn(
        `download of ${logSafeUrl(request.watchUrl)} stopped: the egress guard refused an internal destination`,
      );
      return new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    const code = highlightYtdlpErrorCode(request.watchUrl, attempt.errorLines);
    this.logger.warn(
      `download of ${logSafeUrl(request.watchUrl)} failed: exit=${String(attempt.exitCode)} ${code}`,
    );
    return new HighlightError(code);
  }

  /** Checks the file yt-dlp named and moves it to `source.<ext>`. */
  private async keep(
    request: HighlightDownloadRequest,
    attempt: HighlightDownloadAttempt,
  ): Promise<string> {
    const file = highlightPathInside(attempt.directory, attempt.file ?? '');
    const extension = basename(file).split('.').at(-1)?.toLowerCase() ?? '';
    const bytes = await this.files.fileBytes(file);
    if (bytes === null || bytes === 0n || !HIGHLIGHT_SOURCE_EXTENSIONS.has(extension)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
    }
    if (bytes > request.maxBytes) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    }
    const target = join(request.targetDirectory, `${HIGHLIGHT_SOURCE_FILE_STEM}.${extension}`);
    await this.files.rename(file, target);
    return target;
  }

  /** Folders an earlier run left: their half files are never resumed. */
  private async removeWorkFolders(directory: string): Promise<void> {
    const prefix = `${HIGHLIGHT_DOWNLOAD_DIRECTORY_NAME}${HIGHLIGHT_PARTIAL_FILE_MARKER}`;
    for (const name of await this.files.listNames(directory)) {
      if (name.startsWith(prefix)) await this.files.removeTree(join(directory, name));
    }
  }
}
