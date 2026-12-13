import { Inject, Injectable, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_RESEARCH_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type { ResearchPort } from '../../contracts/ports/highlight-research.port';

/**
 * The model gateway, optional: without it COPY is not registered and the process still boots. The
 * web search is optional too: without it no clip is researched and COPY writes as it always did.
 */
@Injectable()
export class HighlightCopyPortsService {
  constructor(
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly gateway?: ModelGatewayPort,
    @Optional()
    @Inject(HIGHLIGHT_RESEARCH_PORT)
    private readonly search?: ResearchPort,
  ) {}

  hasModels(): boolean {
    return this.gateway !== undefined;
  }

  /** True when a clip can be researched: a web search and a platform model both exist. */
  canResearch(): boolean {
    return this.gateway !== undefined && this.search !== undefined;
  }

  get models(): ModelGatewayPort {
    if (this.gateway === undefined) {
      throw new Error('HIGHLIGHT_MODEL_GATEWAY_PORT is not provided');
    }
    return this.gateway;
  }

  get research(): ResearchPort {
    if (this.search === undefined) throw new Error('HIGHLIGHT_RESEARCH_PORT is not provided');
    return this.search;
  }
}
