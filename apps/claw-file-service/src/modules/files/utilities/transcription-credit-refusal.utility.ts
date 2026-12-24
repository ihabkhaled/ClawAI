import { BillingErrorCode } from '@claw/shared-types';

import { TranscriptionCreditRefusalCode } from '../../../common/enums';
import type { FileCreditRefusal } from '../types/internal-file.types';
import {
  TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE,
  TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
  TRANSCRIPTION_PLAN_LIMIT_MESSAGE,
} from '../constants/transcription-payg.constants';

/**
 * Why a recording has no transcript when credit was the reason, read from what the row already stores: an audio
 * upload's `extractionError`, or a video's `extractionMetadata.media.audioReason`. Undefined for any other cause.
 */
export function transcriptionCreditRefusalOf(
  extractionError: string | null,
  extractionMetadata: unknown,
): FileCreditRefusal | undefined {
  const media = (extractionMetadata as { media?: { audioReason?: unknown } } | null)?.media;
  const reasons = [extractionError, media?.audioReason];
  if (reasons.includes(TRANSCRIPTION_PLAN_LIMIT_MESSAGE)) {
    return BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED;
  }
  if (reasons.includes(TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE)) {
    return TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT;
  }
  return reasons.includes(TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE)
    ? TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE
    : undefined;
}

/** `{ creditRefusal }` for the ingestion state, `{}` when credit was not the cause. */
export function creditRefusalPart(row: {
  extractionError: string | null;
  extractionMetadata: unknown;
}): { creditRefusal?: FileCreditRefusal } {
  const creditRefusal = transcriptionCreditRefusalOf(row.extractionError, row.extractionMetadata);
  return creditRefusal === undefined ? {} : { creditRefusal };
}
