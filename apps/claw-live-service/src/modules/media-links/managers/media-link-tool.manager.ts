import { Injectable, Logger } from '@nestjs/common';
import { MediaLinkFailureCode } from '@claw/shared-types';

import { PROCESS_STDERR_LINE_MAX_CHARS } from '../../../common/utilities/process.constants';
import { runBoundedProcess } from '../../../common/utilities/process.utility';
import { YTDLP_BINARY } from '../../sources/constants/server-pull.constants';
import { EgressRefusal } from '../../sources/enums/egress-refusal.enum';
import { EgressProxyService } from '../../sources/services/egress-proxy.service';
import type { EgressProxySession } from '../../sources/types/egress.types';
import {
  MEDIA_LINK_ERROR_LINE_PATTERN,
  MEDIA_LINK_ERROR_LINES,
} from '../constants/media-link-ytdlp.constants';
import { MediaLinkError } from '../errors/media-link.error';
import type { MediaLinkToolRequest, MediaLinkToolResult } from '../types/media-link.types';

/**
 * One yt-dlp run behind its own egress proxy (public addresses only, bytes capped). The proxy is the
 * SSRF boundary: there is no run without it.
 */
@Injectable()
export class MediaLinkToolManager {
  private readonly logger = new Logger(MediaLinkToolManager.name);

  constructor(private readonly egress: EgressProxyService) {}

  async run(request: MediaLinkToolRequest): Promise<MediaLinkToolResult> {
    const overflow = new AbortController();
    const session = await this.egress.openRun({
      maxDownstreamBytes: request.maxWireBytes,
      onOverflow: () => overflow.abort(),
    });
    let lines: string[] = [];
    try {
      const result = await runBoundedProcess(
        YTDLP_BINARY,
        ['--proxy', session.url, ...request.args],
        {
          timeoutMs: request.timeoutMs,
          maxOutputBytes: request.maxOutputBytes,
          signal: AbortSignal.any([request.signal, overflow.signal]),
          onStderrLine: (line) => {
            if (!MEDIA_LINK_ERROR_LINE_PATTERN.test(line)) return;
            lines = [...lines, line.slice(0, PROCESS_STDERR_LINE_MAX_CHARS)].slice(
              -MEDIA_LINK_ERROR_LINES,
            );
          },
        },
      );
      this.judge(session, result.exitCode);
      return { exitCode: result.exitCode, stdout: result.stdout.toString('utf8'), lines };
    } catch (error: unknown) {
      if (session.stats().overflowed) throw new MediaLinkError(MediaLinkFailureCode.TOO_LARGE);
      throw error;
    } finally {
      await session.close();
    }
  }

  private judge(session: EgressProxySession, exitCode: number | null): void {
    const stats = session.stats();
    if (stats.overflowed) throw new MediaLinkError(MediaLinkFailureCode.TOO_LARGE);
    const inside = stats.refused[EgressRefusal.INTERNAL] ?? 0;
    if (inside === 0) return;
    this.logger.warn(`egress guard refused ${String(inside)} internal destination(s)`);
    if (exitCode !== 0) throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
  }
}
