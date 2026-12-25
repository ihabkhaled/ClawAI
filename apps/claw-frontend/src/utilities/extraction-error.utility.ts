import { ARCHIVE_REJECTION_MESSAGE_KEYS } from '@/constants/archive.constants';
import {
  EXTRACTION_ERROR_GENERIC_KEY,
  EXTRACTION_ERROR_KEY_BY_PDF_CODE,
  EXTRACTION_ERROR_KEY_BY_SENTENCE,
  EXTRACTION_ERROR_KEY_BY_VIDEO_REASON,
  EXTRACTION_ERROR_PDF_CODE_PATTERN,
} from '@/constants/extraction-error.constants';
import { FileIngestionStatus } from '@/enums/file-ingestion-status.enum';
import type { ComposerAttachmentFileStatus } from '@/types/composer-attachment.types';
import { getArchiveRejection } from '@/utilities/archive-status.utility';

/**
 * The i18n key for why a file failed, read from its CODE — never its English
 * `extractionError` sentence. Video: `extractionMetadata.media.failureReason`.
 * Archive: the `ZIP_…:` / `ARCHIVE_…:` prefix. PDF: the `PDF_…:` prefix. Anything else (including a
 * failure with no code at all): the generic localized detail.
 */
export function extractionErrorDetailKey(file: ComposerAttachmentFileStatus): string {
  const videoReason = file.extractionMetadata?.media?.failureReason ?? null;
  if (videoReason !== null) {
    const videoKey = EXTRACTION_ERROR_KEY_BY_VIDEO_REASON.get(videoReason);
    if (videoKey !== undefined) {
      return videoKey;
    }
  }
  const sentenceKey = EXTRACTION_ERROR_KEY_BY_SENTENCE.get(file.extractionError ?? '');
  if (sentenceKey !== undefined) {
    return sentenceKey;
  }
  const archive = getArchiveRejection(file.extractionError, FileIngestionStatus.FAILED);
  if (archive !== null) {
    return ARCHIVE_REJECTION_MESSAGE_KEYS[archive.reason];
  }
  const pdfCode = EXTRACTION_ERROR_PDF_CODE_PATTERN.exec(file.extractionError ?? '')?.[1];
  const pdfKey = pdfCode === undefined ? undefined : EXTRACTION_ERROR_KEY_BY_PDF_CODE.get(pdfCode);
  return pdfKey ?? EXTRACTION_ERROR_GENERIC_KEY;
}
