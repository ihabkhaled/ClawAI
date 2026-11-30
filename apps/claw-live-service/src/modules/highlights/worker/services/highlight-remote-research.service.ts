import { Injectable, Logger } from '@nestjs/common';

import type { ResearchPort } from '../../contracts/ports/highlight-research.port';
import type {
  HighlightResearchNoteInput,
  HighlightResearchQuery,
} from '../../contracts/types/highlight-research.types';
import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_RESEARCH_TIMEOUT_MS,
} from '../../gateway/constants/highlight-gateway.constants';
import { highlightGatewayResearchReplySchema } from '../../gateway/schemas/highlight-gateway-reply.schema';
import { sanitizeHighlightQuery } from '../../research/utilities/highlight-research-query.utility';
import { HighlightGatewayClient } from '../clients/highlight-gateway.client';
import { HighlightWorkerLeaseService } from './highlight-worker-lease.service';

/** ResearchPort in the highlight worker. As the port promises, any failure is an empty list. */
@Injectable()
export class HighlightRemoteResearchService implements ResearchPort {
  private readonly logger = new Logger(HighlightRemoteResearchService.name);

  constructor(
    private readonly gateway: HighlightGatewayClient,
    private readonly leases: HighlightWorkerLeaseService,
  ) {}

  async search(request: HighlightResearchQuery): Promise<HighlightResearchNoteInput[]> {
    // The API sanitizes it again; this keeps an unusable query from leaving at all.
    const query = sanitizeHighlightQuery(request.query);
    if (query === null || request.signal.aborted) return [];
    try {
      const reply = await this.gateway.call(
        HIGHLIGHT_GATEWAY_PATHS.research,
        { lease: this.leases.required(request.jobId), query, language: request.language },
        highlightGatewayResearchReplySchema,
        { timeoutMs: HIGHLIGHT_GATEWAY_RESEARCH_TIMEOUT_MS, signal: request.signal },
      );
      return reply.notes;
    } catch {
      this.logger.warn(`search got no answer jobId=${request.jobId}`);
      return [];
    }
  }
}
