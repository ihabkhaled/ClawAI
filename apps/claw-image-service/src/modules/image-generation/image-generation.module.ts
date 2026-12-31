import { Module } from '@nestjs/common';
import { ImageGenerationController } from './controllers/image-generation.controller';
import { InternalImageController } from './controllers/internal-image.controller';
import { ModelCostClassClient } from './clients/model-cost-class.client';
import { ImageGenerationService } from './services/image-generation.service';
import { ImageGenerationEventsService } from './services/image-generation-events.service';
import { ImageExecutionManager } from './managers/image-execution.manager';
import { ImagePlanGateManager } from './managers/image-plan-gate.manager';
import { ImageStaleJobRecoveryManager } from './managers/image-stale-job-recovery.manager';
import { ImageGenerationRepository } from './repositories/image-generation.repository';
import { ComfyUIProgressAdapter } from '../runtime-progress/adapters/comfyui-progress.adapter';
import { ContentSafetyModule } from '../content-safety/content-safety.module';
import { ImageTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { StableDiffusionWebuiProgressAdapter } from '../runtime-progress/adapters/stable-diffusion-webui-progress.adapter';

@Module({
  // The admin numbers a picture obeys (`media.image.maxSide`, `media.image.referenceMax`).
  imports: [ContentSafetyModule, ImageTunableSettingsModule],
  controllers: [ImageGenerationController, InternalImageController],
  providers: [
    ImageGenerationService,
    ImageGenerationEventsService,
    ImageExecutionManager,
    ImagePlanGateManager,
    ModelCostClassClient,
    ImageStaleJobRecoveryManager,
    ImageGenerationRepository,
    ComfyUIProgressAdapter,
    StableDiffusionWebuiProgressAdapter,
  ],
  exports: [ImageGenerationService, ImagePlanGateManager],
})
export class ImageGenerationModule {}
