import { VideoProcessingFailureReason } from '@claw/shared-types';

import { PLAN_LIMIT_MESSAGE_KEY } from '@/constants/plan-limit.constants';
import { PdfExtractionFailureCode } from '@/enums/pdf-extraction-failure-code.enum';

/**
 * A failed file's `extractionError` is the backend's English sentence, so it is
 * never shown as-is. Its CODE (the video `failureReason` on the row's metadata,
 * or an archive `CODE:` prefix) picks a localized detail; anything else gets
 * the generic one.
 */
export const EXTRACTION_ERROR_GENERIC_KEY = 'mediaUi.attachmentState.failureDetail.generic';

export const EXTRACTION_ERROR_KEY_BY_VIDEO_REASON: ReadonlyMap<string, string> = new Map([
  [
    VideoProcessingFailureReason.NO_VIDEO_STREAM,
    'mediaUi.attachmentState.failureDetail.noVideoStream',
  ],
  [
    VideoProcessingFailureReason.INVALID_DURATION,
    'mediaUi.attachmentState.failureDetail.invalidDuration',
  ],
  [
    VideoProcessingFailureReason.DIMENSIONS_TOO_LARGE,
    'mediaUi.attachmentState.failureDetail.dimensionsTooLarge',
  ],
  [
    VideoProcessingFailureReason.DURATION_TOO_LONG,
    'mediaUi.attachmentState.failureDetail.durationTooLong',
  ],
  [
    VideoProcessingFailureReason.PROBE_TIMEOUT,
    'mediaUi.attachmentState.failureDetail.probeTimeout',
  ],
  [
    VideoProcessingFailureReason.CORRUPT_CONTAINER,
    'mediaUi.attachmentState.failureDetail.corruptContainer',
  ],
  [
    VideoProcessingFailureReason.VIDEO_TOO_LONG_FOR_PLAN,
    'mediaUi.attachmentState.failureDetail.videoTooLongForPlan',
  ],
  [
    VideoProcessingFailureReason.VIDEO_DISABLED_FOR_PLAN,
    'mediaUi.attachmentState.failureDetail.videoDisabledForPlan',
  ],
  [
    VideoProcessingFailureReason.SOURCE_UNREADABLE,
    'mediaUi.attachmentState.failureDetail.sourceUnreadable',
  ],
  [
    VideoProcessingFailureReason.TOOL_UNAVAILABLE,
    'mediaUi.attachmentState.failureDetail.toolUnavailable',
  ],
  [
    VideoProcessingFailureReason.FILE_NOT_FOUND,
    'mediaUi.attachmentState.failureDetail.fileNotFound',
  ],
  [
    VideoProcessingFailureReason.PROCESSING_ERROR,
    'mediaUi.attachmentState.failureDetail.processingError',
  ],
]);

/**
 * A PDF that failed for a reason file-service names itself: its `extractionError` starts with the code
 * (`PDF_EMPTY: ...`), the way archives start with `ZIP_...:`. Any other PDF sentence stays generic.
 */
export const EXTRACTION_ERROR_PDF_CODE_PATTERN = /^(PDF_[A-Z_]+):/u;

export const EXTRACTION_ERROR_KEY_BY_PDF_CODE: ReadonlyMap<string, string> = new Map([
  [PdfExtractionFailureCode.EMPTY, 'mediaUi.attachmentState.failureDetail.pdfEmpty'],
  [
    PdfExtractionFailureCode.TEXT_NOT_STORED,
    'mediaUi.attachmentState.failureDetail.pdfTextNotStored',
  ],
  [
    PdfExtractionFailureCode.PASSWORD_PROTECTED,
    'mediaUi.attachmentState.failureDetail.pdfPassword',
  ],
]);

/**
 * A recording refused at the plan's monthly limit: file-service stores this exact sentence
 * (`TRANSCRIPTION_PLAN_LIMIT_MESSAGE`) and no code, so the sentence is what names the reason.
 */
export const EXTRACTION_ERROR_KEY_BY_SENTENCE: ReadonlyMap<string, string> = new Map([
  [
    "You have reached this month's usage limit of your plan, so this recording was not transcribed.",
    PLAN_LIMIT_MESSAGE_KEY,
  ],
  // An ended trial is stored as its code, never as an English sentence.
  ['PLAN_TRIAL_EXPIRED', 'chat.errors.planTrialExpired'],
]);
