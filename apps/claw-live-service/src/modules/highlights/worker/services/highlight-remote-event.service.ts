import { Injectable, Logger } from '@nestjs/common';

import type { EventPort } from '../../contracts/ports/highlight-event.port';
import type { HighlightEventDraft } from '../../contracts/types/highlight-event.types';
import {
  HIGHLIGHT_GATEWAY_EVENT_TIMEOUT_MS,
  HIGHLIGHT_GATEWAY_PATHS,
} from '../../gateway/constants/highlight-gateway.constants';
import { highlightGatewayAckSchema } from '../../gateway/schemas/highlight-gateway-reply.schema';
import { HighlightGatewayClient } from '../clients/highlight-gateway.client';
import { HighlightWorkerLeaseService } from './highlight-worker-lease.service';

/** EventPort in the highlight worker: the API writes the job stream, so the worker needs no Redis. */
@Injectable()
export class HighlightRemoteEventService implements EventPort {
  private readonly logger = new Logger(HighlightRemoteEventService.name);

  constructor(
    private readonly gateway: HighlightGatewayClient,
    private readonly leases: HighlightWorkerLeaseService,
  ) {}

  /** Never throws: a frame must not fail a job. The lease is read now, before the first await. */
  async publish(jobId: string, event: HighlightEventDraft): Promise<void> {
    const generation = this.leases.generationOf(jobId);
    try {
      await this.gateway.call(
        HIGHLIGHT_GATEWAY_PATHS.eventPublish,
        { jobId, generation, event },
        highlightGatewayAckSchema,
        { timeoutMs: HIGHLIGHT_GATEWAY_EVENT_TIMEOUT_MS },
      );
    } catch {
      this.logger.warn(`publish failed jobId=${jobId} type=${event.type}`);
    }
  }

  /** Throws on a failure, like the Redis bus, so a deletion step is reported. */
  async discard(jobId: string): Promise<void> {
    await this.gateway.call(
      HIGHLIGHT_GATEWAY_PATHS.eventDiscard,
      { jobId },
      highlightGatewayAckSchema,
      { timeoutMs: HIGHLIGHT_GATEWAY_EVENT_TIMEOUT_MS },
    );
  }
}
