import {
  DEEP_REPORT_TRANSLATION_MAX_POLLS,
  DEEP_REPORT_TRANSLATION_POLL_MS,
} from '@/constants/deep-research-report.constants';
import { DeepReportTranslationStatus } from '@/enums/deep-research-report.enum';
import type { DeepReportTranslation } from '@/types/deep-research-report.types';

/** Ask again only while it is being made, and never for ever. */
export function deepReportPollMs(
  translation: DeepReportTranslation | undefined,
  polls: number,
): number | false {
  return translation?.status === DeepReportTranslationStatus.PENDING &&
    polls < DEEP_REPORT_TRANSLATION_MAX_POLLS
    ? DEEP_REPORT_TRANSLATION_POLL_MS
    : false;
}
