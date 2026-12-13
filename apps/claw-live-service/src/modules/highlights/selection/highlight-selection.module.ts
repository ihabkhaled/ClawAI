import { Global, Module } from '@nestjs/common';

import { HighlightAnalysisFilesAdapter } from '../analysis/adapters/highlight-analysis-files.adapter';
import { HighlightCandidateLookManager } from './managers/highlight-candidate-look.manager';
import { HighlightCandidateManager } from './managers/highlight-candidate.manager';
import { HighlightJudgeImageManager } from './managers/highlight-judge-image.manager';
import { HighlightJudgeManager } from './managers/highlight-judge.manager';
import { HighlightSelectManager } from './managers/highlight-select.manager';
import { HighlightSelectionRepository } from './repositories/highlight-selection.repository';
import { HighlightCandidatesStageService } from './services/highlight-candidates-stage.service';
import { HighlightJudgeStageService } from './services/highlight-judge-stage.service';
import { HighlightSelectionPortsService } from './services/highlight-selection-ports.service';

/**
 * The CANDIDATES and JUDGE stages. CANDIDATES is plain code over what was observed; JUDGE asks the
 * user's picks to score the shortlist blind and then ranks it in code. It exports no port; the
 * model gateway comes from the models module and the sweep sheets through the media workspace. The
 * bounded file reader is analysis's adapter. Without a gateway or workspace JUDGE is not
 * registered, so the engine stays off and the service still starts.
 */
@Global()
@Module({
  providers: [
    HighlightAnalysisFilesAdapter,
    HighlightSelectionRepository,
    HighlightSelectionPortsService,
    HighlightCandidateManager,
    HighlightCandidateLookManager,
    HighlightJudgeImageManager,
    HighlightJudgeManager,
    HighlightSelectManager,
    HighlightCandidatesStageService,
    HighlightJudgeStageService,
  ],
})
export class HighlightSelectionModule {}
