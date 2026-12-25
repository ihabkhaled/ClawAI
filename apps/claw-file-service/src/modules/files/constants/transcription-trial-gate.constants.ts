import { HttpStatus } from '@nestjs/common';

import { type TranscriptionTrialRefusal } from '../types/transcription-trial-gate.types';

export const TRANSCRIPTION_TRIAL_OVER_MESSAGE = 'Plan trial expired';

/** The account service did not answer: nothing paid starts, as in chat. */
export const TRANSCRIPTION_ACCOUNT_UNREADABLE: TranscriptionTrialRefusal = {
  code: 'ENTITLEMENTS_UNAVAILABLE',
  message: 'Your plan could not be checked. Try again in a moment.',
  status: HttpStatus.SERVICE_UNAVAILABLE,
  reasonCode: 'CREDIT_CHECK_UNAVAILABLE',
};
