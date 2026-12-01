import { type HttpStatus } from '@nestjs/common';
import { type TranscribeChunkFailedAttempt } from '../../modules/files/types/transcribe-chunk.types';
import { type TranscribeChunkErrorCode } from '../enums/transcribe-chunk-error-code.enum';
import { BusinessException } from './business.exception';

/** A refusal of the platform-paid chunk transcription, carrying its wire `code` (rule 18). */
export class TranscribeChunkException extends BusinessException {
  constructor(
    code: TranscribeChunkErrorCode,
    message: string,
    status: HttpStatus,
    /** The calls this refusal was billed for; sent in the body so the caller can book them. */
    readonly failedAttempts: readonly TranscribeChunkFailedAttempt[] = [],
  ) {
    super(message, code, status);
  }
}
