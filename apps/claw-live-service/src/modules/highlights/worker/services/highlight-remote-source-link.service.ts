import { Injectable, Logger } from '@nestjs/common';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type { HighlightSourceLinkPort } from '../../contracts/ports/highlight-source-link.port';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_SOURCE_LINK_TIMEOUT_MS,
  HIGHLIGHT_GATEWAY_SOURCE_READY_TIMEOUT_MS,
} from '../../gateway/constants/highlight-gateway.constants';
import {
  highlightGatewaySourceLinkReplySchema,
  highlightGatewaySourceReadyReplySchema,
} from '../../gateway/schemas/highlight-gateway-reply.schema';
import type { HighlightSourceFetchLink } from '../../source-fetch/types/highlight-source-fetch.types';
import { HighlightGatewayClient } from '../clients/highlight-gateway.client';

/**
 * HighlightSourceLinkPort in the isolated worker: the worker has no key, so both questions go to the
 * API role through the gateway (ADR-302). Anything but a lost lease is "no answer": `false` or `null`,
 * and the stage keeps its own original error. The vendor link is a signed address and is never logged.
 */
@Injectable()
export class HighlightRemoteSourceLinkService implements HighlightSourceLinkPort {
  private readonly logger = new Logger(HighlightRemoteSourceLinkService.name);

  constructor(private readonly gateway: HighlightGatewayClient) {}

  async isReady(lease: HighlightJobLease, signal: AbortSignal): Promise<boolean> {
    try {
      const reply = await this.gateway.call(
        HIGHLIGHT_GATEWAY_PATHS.sourceFetchReady,
        { lease: this.wire(lease) },
        highlightGatewaySourceReadyReplySchema,
        { timeoutMs: HIGHLIGHT_GATEWAY_SOURCE_READY_TIMEOUT_MS, signal },
      );
      return reply.ready;
    } catch (error: unknown) {
      if (error instanceof HighlightLeaseLostError) throw error;
      this.logger.warn(`the paid fetch got no answer jobId=${lease.jobId}`);
      return false;
    }
  }

  async link(
    lease: HighlightJobLease,
    maxHeight: number,
    signal: AbortSignal,
  ): Promise<HighlightSourceFetchLink | null> {
    try {
      const reply = await this.gateway.call(
        HIGHLIGHT_GATEWAY_PATHS.sourceLink,
        { lease: this.wire(lease), maxHeight },
        highlightGatewaySourceLinkReplySchema,
        { timeoutMs: HIGHLIGHT_GATEWAY_SOURCE_LINK_TIMEOUT_MS, signal },
      );
      return reply.link;
    } catch (error: unknown) {
      if (error instanceof HighlightLeaseLostError) throw error;
      this.logger.warn(`the paid fetch gave no link jobId=${lease.jobId}`);
      return null;
    }
  }

  /** Exactly the three fields the gateway's strict schema accepts. */
  private wire(lease: HighlightJobLease): HighlightJobLease {
    return { jobId: lease.jobId, generation: lease.generation, owner: lease.owner };
  }
}
