import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import type { EgressProxySession } from '../../../sources/types/egress.types';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import {
  HIGHLIGHT_DOWNLOAD_FALLBACK_FREE_BYTES,
  HIGHLIGHT_DOWNLOAD_WATCH_MS,
  HIGHLIGHT_YTDLP_EXPECTED_SIZE_FILE,
  HIGHLIGHT_YTDLP_EXPECTED_SIZE_MAX_CHARS,
} from '../constants/highlight-ytdlp.constants';
import type {
  HighlightWatchdogLimits,
  HighlightWatchdogState,
} from '../types/highlight-media-module.types';
import {
  highlightDownloadProgress,
  judgeHighlightDownload,
} from '../utilities/highlight-download.utility';

/**
 * Looks at a running download every few seconds: the folder's size, the bytes on the wire and the
 * volume's free space. It reports the progress; a broken rule aborts the download with its code,
 * which kills the process group.
 */
@Injectable()
export class HighlightDownloadWatchdogManager {
  constructor(private readonly files: HighlightMediaFilesAdapter) {}

  /** Starts watching; the returned function stops it. */
  async start(request: {
    directory: string;
    maxBytes: bigint;
    proxy: EgressProxySession;
    policy: HighlightPolicyPort | undefined;
    stop: AbortController;
    onProgress: (fraction: number) => void;
  }): Promise<() => void> {
    const active = await request.policy?.active().catch(() => null);
    const limits: HighlightWatchdogLimits = {
      maxBytes: request.maxBytes,
      minFreeBytes:
        active === null || active === undefined
          ? HIGHLIGHT_DOWNLOAD_FALLBACK_FREE_BYTES
          : BigInt(active.config.minFreeDiskBytes),
    };
    let state: HighlightWatchdogState = { progressKey: '', progressAt: Date.now() };
    let busy = false;
    const tick = async (): Promise<void> => {
      const [directoryBytes, freeBytes] = await Promise.all([
        this.files.directoryBytes(request.directory),
        this.files.freeBytes(request.directory),
      ]);
      const stats = request.proxy.stats();
      const verdict = judgeHighlightDownload(
        state,
        {
          directoryBytes,
          freeBytes,
          wireBytes: stats.bytesDown + stats.bytesUp,
          now: Date.now(),
        },
        limits,
      );
      state = verdict.state;
      await this.report(request.directory, directoryBytes, request.onProgress);
      if (verdict.errorCode !== null) request.stop.abort(new HighlightError(verdict.errorCode));
    };
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      // A tick that cannot read the folder judges nothing; the wall clock still bounds the run.
      void tick()
        .catch(() => null)
        .finally(() => {
          busy = false;
        });
    }, HIGHLIGHT_DOWNLOAD_WATCH_MS);
    return () => clearInterval(timer);
  }

  private async report(
    directory: string,
    directoryBytes: bigint,
    onProgress: (fraction: number) => void,
  ): Promise<void> {
    const expected = await this.files.readHead(
      join(directory, HIGHLIGHT_YTDLP_EXPECTED_SIZE_FILE),
      HIGHLIGHT_YTDLP_EXPECTED_SIZE_MAX_CHARS,
    );
    const fraction = highlightDownloadProgress(directoryBytes, expected);
    if (fraction !== null) onProgress(fraction);
  }
}
