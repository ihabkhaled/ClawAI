import { Module } from '@nestjs/common';

import { ContentSafetyModule } from '../content-safety/content-safety.module';
import { ImageGenerationModule } from '../image-generation/image-generation.module';
import { ImageTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { AudioGenerationController } from './controllers/audio-generation.controller';
import { InternalAudioController } from './controllers/internal-audio.controller';
import { InternalAudioSpeechChainController } from './controllers/internal-audio-speech-chain.controller';
import { AudioExecutionManager } from './managers/audio-execution.manager';
import { AudioStaleJobRecoveryManager } from './managers/audio-stale-job-recovery.manager';
import { AudioGenerationRepository } from './repositories/audio-generation.repository';
import { AudioGenerationService } from './services/audio-generation.service';
import { AudioSettingsService } from './services/audio-settings.service';

/**
 * Speech and music generation. Lives beside the video module and shares its plan gate
 * (`allowImageGeneration`, the media generation unlock) and the same PAYG meter;
 * everything else (jobs, adapters, storage) is its own.
 */
@Module({
  imports: [ContentSafetyModule, ImageGenerationModule, ImageTunableSettingsModule],
  controllers: [
    AudioGenerationController,
    InternalAudioSpeechChainController,
    InternalAudioController,
  ],
  providers: [
    AudioGenerationService,
    AudioExecutionManager,
    AudioStaleJobRecoveryManager,
    AudioGenerationRepository,
    AudioSettingsService,
  ],
  // The video project makes its voice and music through the same execution path (hold, vendor chain, store).
  exports: [AudioGenerationService, AudioExecutionManager, AudioSettingsService],
})
export class AudioGenerationModule {}
