import { Global, Module } from '@nestjs/common';

import { HighlightAlignerProcessAdapter } from './adapters/highlight-aligner-process.adapter';
import { HighlightAnalysisFilesAdapter } from './adapters/highlight-analysis-files.adapter';
import { HighlightTranscriptionClient } from './clients/highlight-transcription.client';
import { HighlightAssetManager } from './managers/highlight-asset.manager';
import { HighlightObserveManager } from './managers/highlight-observe.manager';
import { HighlightSheetViewerManager } from './managers/highlight-sheet-viewer.manager';
import { HighlightTranscribeManager } from './managers/highlight-transcribe.manager';
import { HighlightWordTimingManager } from './managers/highlight-word-timing.manager';
import { HighlightAnalysisRepository } from './repositories/highlight-analysis.repository';
import { HighlightAnalysisPortsService } from './services/highlight-analysis-ports.service';
import { HighlightObserveStageService } from './services/highlight-observe-stage.service';
import { HighlightTranscribeStageService } from './services/highlight-transcribe-stage.service';
import { HighlightWordAlignerService } from './services/highlight-word-aligner.service';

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
    HighlightAlignerProcessAdapter,
    HighlightWordAlignerService,
    HighlightWordTimingManager,
    HighlightTranscribeManager,
    HighlightSheetViewerManager,
    HighlightObserveManager,
    HighlightTranscribeStageService,
    HighlightObserveStageService,
  ],
})
export class HighlightAnalysisModule {}
