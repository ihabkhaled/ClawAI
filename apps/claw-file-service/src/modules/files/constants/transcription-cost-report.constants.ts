// The admin view of what the platform paid for speech-to-text (`transcription_platform_costs`).
// Declaration ownership: rules/12.

import { TranscriptionUnusableReason } from '../../../common/enums';
import { type TranscriptionCostOutcomeField } from '../types/transcription-cost-report.types';

export const TRANSCRIPTION_COST_REPORT_MS_PER_DAY = 86_400_000;
export const TRANSCRIPTION_COST_REPORT_DEFAULT_DAYS = 30;
export const TRANSCRIPTION_COST_REPORT_MAX_DAYS = 90;

/**
 * Which outcome column a stored reason counts in. Every reason lands in exactly one, so the four
 * columns add up to the calls. A reason not named here is a plain failure.
 */
export const TRANSCRIPTION_COST_OUTCOME_BY_REASON: Readonly<
  Partial<Record<string, TranscriptionCostOutcomeField>>
> = {
  [TranscriptionUnusableReason.TRUNCATED]: 'cutOffCalls',
  [TranscriptionUnusableReason.BLOCKED]: 'blockedCalls',
  [TranscriptionUnusableReason.UNDELIVERED]: 'undeliveredCalls',
};
