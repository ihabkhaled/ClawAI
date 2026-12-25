import { type HttpStatus } from '@nestjs/common';
import { type FileTranscribeFailureReasonCode } from '@claw/shared-types';

export type TranscriptionTrialRefusal = {
  code: string;
  message: string;
  status: HttpStatus;
  reasonCode: FileTranscribeFailureReasonCode;
};
