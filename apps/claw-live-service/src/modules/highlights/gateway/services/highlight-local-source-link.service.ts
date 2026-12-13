import { Injectable, Logger } from '@nestjs/common';

import type { HighlightSourceLinkPort } from '../../contracts/ports/highlight-source-link.port';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import type { HighlightSourceFetchLink } from '../../source-fetch/types/highlight-source-fetch.types';
import { HighlightGatewaySourceFetchManager } from '../managers/highlight-gateway-source-fetch.manager';

/**
 * HighlightSourceLinkPort when the engine and the API share one process (`LIVE_ROLE=all`, development):
 * the same manager the worker's gateway route calls, so the same lease, YouTube, attempt and daily checks
 * apply; there is just no HTTP hop. Never provided to the isolated worker, which asks over the gateway.
 * Whatever cannot be answered is `false` / `null`: the caller keeps its own original error.
 */
@Injectable()
export class HighlightLocalSourceLinkService implements HighlightSourceLinkPort {
  private readonly logger = new Logger(HighlightLocalSourceLinkService.name);

  constructor(private readonly manager: HighlightGatewaySourceFetchManager) {}

  async isReady(lease: HighlightJobLease, _signal: AbortSignal): Promise<boolean> {
    try {
      return (await this.manager.ready({ lease })).ready;
    } catch {
      this.logger.warn(`the paid fetch could not be asked jobId=${lease.jobId}`);
      return false;
    }
  }

  async link(
    lease: HighlightJobLease,
    maxHeight: number,
    signal: AbortSignal,
  ): Promise<HighlightSourceFetchLink | null> {
    try {
      const reply = await this.manager.link({ lease, maxHeight }, signal);
      return reply.link;
    } catch {
      this.logger.warn(`the paid fetch gave no link jobId=${lease.jobId}`);
      return null;
    }
  }
}
