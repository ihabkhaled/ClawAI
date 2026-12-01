import { Module } from '@nestjs/common';

import { FetchModule } from '../fetch/fetch.module';
import { MediaTranscriptionClient } from './clients/media-transcription.client';
import { ResearchMediaTranscriptionRepository } from './repositories/research-media-transcription.repository';
import { MediaDownloadService } from './services/media-download.service';
import { MediaSpeechService } from './services/media-speech.service';
import { SpeechAdmissionService } from './services/speech-admission.service';

/** Speech to text for audio and video the user linked (ADR-251). */
@Module({
  imports: [FetchModule],
  providers: [
    MediaTranscriptionClient,
    ResearchMediaTranscriptionRepository,
    MediaDownloadService,
    SpeechAdmissionService,
    MediaSpeechService,
  ],
  exports: [MediaSpeechService],
})
export class MediaModule {}
