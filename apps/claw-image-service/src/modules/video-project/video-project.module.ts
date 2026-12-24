import { Module } from '@nestjs/common';

import { AudioGenerationModule } from '../audio-generation/audio-generation.module';
import { ContentSafetyModule } from '../content-safety/content-safety.module';
import { ImageGenerationModule } from '../image-generation/image-generation.module';
import { ImageExecutionManager } from '../image-generation/managers/image-execution.manager';
import { ComfyUIProgressAdapter } from '../runtime-progress/adapters/comfyui-progress.adapter';
import { StableDiffusionWebuiProgressAdapter } from '../runtime-progress/adapters/stable-diffusion-webui-progress.adapter';
import { ImageTunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { VideoGenerationModule } from '../video-generation/video-generation.module';
import { CreditVideoMoneyClient } from './clients/credit-video-money.client';
import { FileComposeClient } from './clients/file-compose.client';
import { VideoMusicMakerAdapter } from './clients/video-music-maker.adapter';
import { VideoPictureMakerAdapter } from './clients/video-picture-maker.adapter';
import { VideoShotJudgeAdapter } from './clients/video-shot-judge.adapter';
import { VideoShotSeamAdapter } from './clients/video-shot-seam.adapter';
import { VideoVoiceMakerAdapter } from './clients/video-voice-maker.adapter';
import {
  VIDEO_CLOCK,
  VIDEO_COMPOSE_PORT,
  VIDEO_FILE_KEEPER_PORT,
  VIDEO_JUDGE_PORT,
  VIDEO_MONEY_PORT,
  VIDEO_MUSIC_PORT,
  VIDEO_PICTURE_PORT,
  VIDEO_PROJECT_STORE,
  VIDEO_SETTINGS,
  VIDEO_SHOT_RUNNER_PORT,
  VIDEO_VOICE_PORT,
} from './constants/video-project-runtime.constants';
import { InternalVideoProjectController } from './controllers/internal-video-project.controller';
import { VideoProjectController } from './controllers/video-project.controller';
import { VideoProjectAssembleManager } from './managers/video-project-assemble.manager';
import { VideoProjectAudioManager } from './managers/video-project-audio.manager';
import { VideoProjectFinisherManager } from './managers/video-project-finisher.manager';
import { VideoProjectPicturesManager } from './managers/video-project-pictures.manager';
import { VideoProjectRunnerManager } from './managers/video-project-runner.manager';
import { VideoProjectShotBooker } from './managers/video-project-shot-booker.manager';
import { VideoProjectShotsManager } from './managers/video-project-shots.manager';
import { VideoProjectWorkerManager } from './managers/video-project-worker.manager';
import { VideoProjectRepository } from './repositories/video-project.repository';
import { VideoDirectorLimitsService } from './services/video-director-limits.service';
import { VideoProjectCreateService } from './services/video-project-create.service';
import { VideoProjectLifecycleService } from './services/video-project-lifecycle.service';
import { VideoProjectSettingsService } from './services/video-project-settings.service';

/**
 * The multi-shot video project (ADR-329): the durable tables, the runner that makes the video, the user routes the
 * chat card calls and the internal routes chat-service calls. The voice and music come from the audio module's own
 * execution path, the quality check from the media judge. The whole feature sits behind the
 * admin switch `media.video.projectsEnabled`, seeded OFF.
 */
@Module({
  imports: [
    AudioGenerationModule,
    ContentSafetyModule,
    ImageGenerationModule,
    ImageTunableSettingsModule,
    VideoGenerationModule,
  ],
  controllers: [VideoProjectController, InternalVideoProjectController],
  providers: [
    VideoProjectRepository,
    VideoProjectSettingsService,
    CreditVideoMoneyClient,
    FileComposeClient,
    VideoShotSeamAdapter,
    VideoVoiceMakerAdapter,
    VideoMusicMakerAdapter,
    VideoShotJudgeAdapter,
    VideoProjectShotBooker,
    // Our own picture generation, used directly so a picture's hold has a name a refund can use. The module
    // exports only the queued service, so the executor and its two progress adapters are provided here.
    ComfyUIProgressAdapter,
    StableDiffusionWebuiProgressAdapter,
    ImageExecutionManager,
    VideoPictureMakerAdapter,
    VideoProjectPicturesManager,
    { provide: VIDEO_PICTURE_PORT, useExisting: VideoPictureMakerAdapter },
    VideoProjectShotsManager,
    VideoProjectAudioManager,
    VideoProjectAssembleManager,
    VideoProjectFinisherManager,
    VideoProjectRunnerManager,
    VideoProjectWorkerManager,
    VideoProjectLifecycleService,
    VideoProjectCreateService,
    VideoDirectorLimitsService,
    { provide: VIDEO_PROJECT_STORE, useExisting: VideoProjectRepository },
    { provide: VIDEO_SETTINGS, useExisting: VideoProjectSettingsService },
    { provide: VIDEO_MONEY_PORT, useExisting: CreditVideoMoneyClient },
    { provide: VIDEO_SHOT_RUNNER_PORT, useExisting: VideoShotSeamAdapter },
    { provide: VIDEO_VOICE_PORT, useExisting: VideoVoiceMakerAdapter },
    { provide: VIDEO_MUSIC_PORT, useExisting: VideoMusicMakerAdapter },
    { provide: VIDEO_JUDGE_PORT, useExisting: VideoShotJudgeAdapter },
    { provide: VIDEO_COMPOSE_PORT, useExisting: FileComposeClient },
    { provide: VIDEO_FILE_KEEPER_PORT, useExisting: FileComposeClient },
    { provide: VIDEO_CLOCK, useValue: (): Date => new Date() },
  ],
  exports: [VideoProjectRepository],
})
export class VideoProjectModule {}
