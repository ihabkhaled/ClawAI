import { Global, Module } from '@nestjs/common';

import { HighlightRenderDirectoryAdapter } from './adapters/highlight-render-directory.adapter';
import { HighlightCaptionManager } from './managers/highlight-caption.manager';
import { HighlightCaptionCorrectionManager } from './managers/highlight-caption-correction.manager';
import { HighlightClipEditManager } from './managers/highlight-clip-edit.manager';
import { HighlightFfmpegManager } from './managers/highlight-ffmpeg.manager';
import { HighlightRenderOutputManager } from './managers/highlight-render-output.manager';
import { HighlightRenderRecordManager } from './managers/highlight-render-record.manager';
import { HighlightRenderUnitManager } from './managers/highlight-render-unit.manager';
import { HighlightClipEditQueueRepository } from './repositories/highlight-clip-edit-queue.repository';
import { HighlightRenderRepository } from './repositories/highlight-render.repository';
import { HighlightClipEditLoopService } from './services/highlight-clip-edit-loop.service';
import { HighlightRenderStageService } from './services/highlight-render-stage.service';

/**
 * The RENDER stage: each clip as a portrait and/or landscape MP4 with burned captions in the job's
 * output language (screened, corrected from context and translated when the speech is in another
 * one, in cues of two to three seconds), a thumbnail and a SubRip file.
 * One fixed charge per rendition. It also renders the users' re-cuts (ADR-280, no charge) in a small
 * loop of its own, only where the engine runs. It exports no port; the clip speech port (optional: the clip heard again) comes from analysis or the worker pipeline, the clip store from delivery, the work
 * directory and ffprobe from media, charging from billing. All foreign ports are optional: without
 * one the stage does not register, so the engine stays off and the service still starts.
 */
@Global()
@Module({
  providers: [
    HighlightRenderRepository,
    HighlightFfmpegManager,
    HighlightRenderDirectoryAdapter,
    HighlightCaptionCorrectionManager,
    HighlightCaptionManager,
    HighlightRenderOutputManager,
    HighlightRenderRecordManager,
    HighlightRenderUnitManager,
    HighlightRenderStageService,
    HighlightClipEditQueueRepository,
    HighlightClipEditManager,
    HighlightClipEditLoopService,
  ],
})
export class HighlightRenderModule {}
