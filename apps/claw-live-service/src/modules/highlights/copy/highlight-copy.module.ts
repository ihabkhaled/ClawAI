import { Global, Module } from '@nestjs/common';

import { HighlightSelectionRepository } from '../selection/repositories/highlight-selection.repository';
import { HighlightClipResearchManager } from './managers/highlight-clip-research.manager';
import { HighlightCopyManager } from './managers/highlight-copy.manager';
import { HighlightCopyRepository } from './repositories/highlight-copy.repository';
import { HighlightCopyPortsService } from './services/highlight-copy-ports.service';
import { HighlightCopyStageService } from './services/highlight-copy-stage.service';

/**
 * Titles, descriptions and tags: the COPY stage. The lead pick writes them in the job's output
 * language; the template text selection created stays whenever it cannot. It exports no port.
 * The web search (HIGHLIGHT_RESEARCH_PORT) is optional: with it each clip is researched first.
 * What was said and seen in a clip is read with selection's repository (same work package).
 */
@Global()
@Module({
  providers: [
    HighlightSelectionRepository,
    HighlightCopyRepository,
    HighlightCopyPortsService,
    HighlightClipResearchManager,
    HighlightCopyManager,
    HighlightCopyStageService,
  ],
})
export class HighlightCopyModule {}
