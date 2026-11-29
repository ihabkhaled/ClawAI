import { Global, Module } from '@nestjs/common';

import { HighlightAnalysisFilesAdapter } from './adapters/highlight-analysis-files.adapter';
import { HighlightTranscriptionClient } from './clients/highlight-transcription.client';
import { HighlightAssetManager } from './managers/highlight-asset.manager';
import { HighlightObserveManager } from './managers/highlight-observe.manager';
import { HighlightSheetViewerManager } from './managers/highlight-sheet-viewer.manager';
import { HighlightTranscribeManager } from './managers/highlight-transcribe.manager';
import { HighlightAnalysisRepository } from './repositories/highlight-analysis.repository';
import { HighlightAnalysisPortsService } from './services/highlight-analysis-ports.service';
import { HighlightObserveStageService } from './services/highlight-observe-stage.service';
import { HighlightTranscribeStageService } from './services/highlight-transcribe-stage.service';

/**
 * The TRANSCRIBE and OBSERVE stages (SCAN belongs to the media module, which also stores the
 * signals and sweep sheets both of them read). It exports no port. The media, model and charge
 * ports come from their own modules and are optional: a stage with a missing port is not
 * registered.
 */
@Global()
@Module({
  providers: [
    HighlightAnalysisFilesAdapter,
    HighlightTranscriptionClient,
    HighlightAnalysisRepository,
    HighlightAnalysisPortsService,
    HighlightAssetManager,
    HighlightTranscribeManager,
    HighlightSheetViewerManager,
    HighlightObserveManager,
    HighlightTranscribeStageService,
    HighlightObserveStageService,
  ],
})
export class HighlightAnalysisModule {}
