import { Module } from '@nestjs/common';

import { ContentSafetyModule } from '../content-safety/content-safety.module';
import { ImageGenerationModule } from '../image-generation/image-generation.module';
import { ImageTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { InternalVideoController } from './controllers/internal-video.controller';
import { VideoGenerationController } from './controllers/video-generation.controller';
import { VideoExecutionManager } from './managers/video-execution.manager';
import { VideoProviderRegistryManager } from './managers/video-provider-registry.manager';
import { VideoSourceImageManager } from './managers/video-source-image.manager';
import { VideoStaleJobRecoveryManager } from './managers/video-stale-job-recovery.manager';
import { VideoGenerationRepository } from './repositories/video-generation.repository';
import { VideoGenerationService } from './services/video-generation.service';
import { VideoLimitsService } from './services/video-limits.service';
import { VideoShotService } from './services/video-shot.service';

/**
 * Text-to-video generation (ADR-137). Lives beside the image module and shares its
 * plan gate (`allowImageGeneration`, the media generation unlock) and the same
 * PAYG meter; everything else (jobs, adapters, storage) is its own. `VideoShotService` is the
 * single-clip seam the multi-shot project runner calls (VIDEO-SEAM.md).
 */
@Module({
  imports: [ContentSafetyModule, ImageGenerationModule, ImageTunableSettingsModule],
  controllers: [VideoGenerationController, InternalVideoController],
  providers: [
    VideoGenerationService,
    VideoLimitsService,
    VideoShotService,
    VideoProviderRegistryManager,
    VideoExecutionManager,
    VideoSourceImageManager,
    VideoStaleJobRecoveryManager,
    VideoGenerationRepository,
  ],
  exports: [VideoGenerationService, VideoShotService],
})
export class VideoGenerationModule {}
