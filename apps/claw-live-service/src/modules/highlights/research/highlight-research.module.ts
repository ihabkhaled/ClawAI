import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_RESEARCH_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightResearchClient } from './clients/highlight-research.client';
import { HighlightResearchManager } from './managers/highlight-research.manager';
import { HighlightResearchRepository } from './repositories/highlight-research.repository';
import { HighlightResearchStageService } from './services/highlight-research-stage.service';

/**
 * The RESEARCH stage and web search. Provides and exports HIGHLIGHT_RESEARCH_PORT; @Global, so no
 * other module imports it. The model gateway, stage registry and event port come from their own
 * modules and are optional: without the gateway the stage is not registered.
 */
@Global()
@Module({
  providers: [
    HighlightResearchClient,
    { provide: HIGHLIGHT_RESEARCH_PORT, useExisting: HighlightResearchClient },
    HighlightResearchRepository,
    HighlightResearchManager,
    HighlightResearchStageService,
  ],
  exports: [HIGHLIGHT_RESEARCH_PORT],
})
export class HighlightResearchModule {}
