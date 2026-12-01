import { Injectable } from '@nestjs/common';
import { type TranscribeMediaDto } from '../dto/transcribe-media.dto';
import { TranscriptionMediaManager } from '../managers/transcription-media.manager';
import { type TranscribeChunkCaller } from '../types/transcribe-chunk.types';
import { type TranscribeMediaResult } from '../types/transcribe-media.types';

/**
 * `POST /internal/files/transcribe-media` (ADR-251): a recording a user linked in research, read
 * at the platform's cost. Service-token only; there is no wallet.
 */
@Injectable()
export class TranscriptionMediaService {
  constructor(private readonly manager: TranscriptionMediaManager) {}

  async transcribeMedia(
    dto: TranscribeMediaDto,
    caller: TranscribeChunkCaller,
  ): Promise<TranscribeMediaResult> {
    return this.manager.transcribe(dto, caller);
  }
}
