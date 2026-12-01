import { TranscriptionUnusableReason } from '../../../common/enums';
import { TRANSCRIPTION_PAYG_TIMEOUT_ERROR_CODES } from '../constants/transcription-payg.constants';
import {
  TRANSCRIPTION_ABORTED_ERROR_CODE,
  TRANSCRIPTION_CONNECT_SYSCALL,
  TRANSCRIPTION_CONNECTION_LOST_ERROR_CODES,
} from '../constants/transcription-deadline.constants';
import { type TranscriptionProviderResult } from '../types/transcription.types';
import { type ProviderErrorShape } from '../types/transcription-error.types';
import {
  estimateGeminiAudioTokens,
  estimateGeminiPromptTokens,
} from './transcription-payg.utility';

/**
 * Why a sent provider call has no outcome, or null when it has one. A call with an HTTP status was
 * answered (a provider does not bill an error status); one that never connected was never sent.
 * What is left (a timeout, an abort, a connection lost on the way back) may have been billed, and
 * its usage will never be known.
 */
export function unansweredReasonOf(error: unknown): TranscriptionUnusableReason | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const { response, code, cause } = error as ProviderErrorShape;
  if (response !== undefined || code === undefined) {
    return null;
  }
  if (cause?.syscall === TRANSCRIPTION_CONNECT_SYSCALL) {
    return null;
  }
  if (code === TRANSCRIPTION_ABORTED_ERROR_CODE) {
    return TranscriptionUnusableReason.CANCELLED;
  }
  if (TRANSCRIPTION_PAYG_TIMEOUT_ERROR_CODES.includes(code)) {
    return TranscriptionUnusableReason.TIMEOUT;
  }
  return TRANSCRIPTION_CONNECTION_LOST_ERROR_CODES.includes(code)
    ? TranscriptionUnusableReason.CONNECTION_LOST
    : null;
}

/**
 * The MOST a call could have been billed for, as a stand-in for its unknown usage: the audio it was
 * sent plus the instruction in, and the whole output ceiling it was granted out. A per-second model
 * is priced from `durationSeconds`. Never a user charge.
 */
export function unansweredUsageBound(
  audioSeconds: number,
  maxOutputTokens: number,
): TranscriptionProviderResult {
  return {
    text: '',
    durationSeconds: audioSeconds,
    usage: {
      promptTokens: estimateGeminiPromptTokens(audioSeconds),
      audioPromptTokens: estimateGeminiAudioTokens(audioSeconds),
      completionTokens: maxOutputTokens,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    },
  };
}
