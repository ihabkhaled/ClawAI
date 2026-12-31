import { and, not, or } from '@prisma/orm-postgres/orm-client';

import { FileIngestionStatus } from '../../../generated/prisma';
import { OWNER_PLACEHOLDER_PROCESSING_CEILING_MS } from '../constants/effective-ingestion.constants';
import { AUDIO_PLACEHOLDER_PREFIX } from '../constants/transcription.constants';
import { VIDEO_PLACEHOLDER_PREFIX } from '../constants/video-processing.constants';
import type { FileCondition } from '../types/file-columns.types';

// The owner-facing file list's `?ingestionStatus=` filter, expressed as a
// query-level condition that selects exactly the rows
// `withOwnerFacingIngestionStatus` would SHOW with that status. No migration,
// no bulk update (rule 42 item 10): the stored column is never touched; the
// condition reads the same placeholder prefixes and ceiling the mapping reads.
// Pure — it builds a condition, it does not query.

/** An audio or video row still carrying its placeholder (stored COMPLETED). */
export function placeholderRowWhere(): FileCondition {
  return (file) =>
    or(
      and(file.mimeType.like('video/%'), file.extractedText.like(`${VIDEO_PLACEHOLDER_PREFIX}%`)),
      and(file.mimeType.like('audio/%'), file.extractedText.like(`${AUDIO_PLACEHOLDER_PREFIX}%`)),
    );
}

/** A placeholder row the owner view reports as PROCESSING: no error, inside the ceiling. */
function placeholderShownProcessing(cutoff: Date): FileCondition {
  return (file) =>
    and(
      file.ingestionStatus.eq(FileIngestionStatus.COMPLETED),
      placeholderRowWhere()(file),
      file.extractionError.isNull(),
      file.updatedAt.gte(cutoff),
    );
}

/** A placeholder row the owner view reports as FAILED: it carries a reason. */
function placeholderShownFailed(): FileCondition {
  return (file) =>
    and(
      file.ingestionStatus.eq(FileIngestionStatus.COMPLETED),
      placeholderRowWhere()(file),
      file.extractionError.isNotNull(),
    );
}

/**
 * The rows whose OWNER-FACING effective status is `status` at `now`
 * (`resolveEffectiveIngestionStatus` with OWNER_PLACEHOLDER_PROCESSING_CEILING_MS):
 *
 * - PROCESSING: stored PROCESSING, plus placeholder rows stored COMPLETED with no
 *   error whose last write is inside the ceiling.
 * - FAILED: stored FAILED, plus placeholder rows stored COMPLETED with an error.
 * - COMPLETED: stored COMPLETED, minus both of those placeholder cases. A
 *   placeholder past the ceiling is shown COMPLETED, so it stays here.
 * - PENDING: stored PENDING (the mapping never changes it).
 *
 * SQL NULL trap: `NOT (extracted_text LIKE …)` is NULL, not TRUE, for a row
 * with no text, so COMPLETED lists `extractedText: null` explicitly rather than
 * relying on the negation to keep it.
 */
export function effectiveIngestionStatusWhere(
  status: FileIngestionStatus,
  now: number = Date.now(),
): FileCondition {
  const cutoff = new Date(now - OWNER_PLACEHOLDER_PROCESSING_CEILING_MS);
  switch (status) {
    case FileIngestionStatus.PROCESSING: {
      return (file) =>
        or(
          file.ingestionStatus.eq(FileIngestionStatus.PROCESSING),
          placeholderShownProcessing(cutoff)(file),
        );
    }
    case FileIngestionStatus.FAILED: {
      return (file) =>
        or(file.ingestionStatus.eq(FileIngestionStatus.FAILED), placeholderShownFailed()(file));
    }
    case FileIngestionStatus.COMPLETED: {
      return (file) =>
        and(
          file.ingestionStatus.eq(FileIngestionStatus.COMPLETED),
          or(
            file.extractedText.isNull(),
            not(placeholderRowWhere()(file)),
            and(
              placeholderRowWhere()(file),
              file.extractionError.isNull(),
              file.updatedAt.lt(cutoff),
            ),
          ),
        );
    }
    case FileIngestionStatus.PENDING: {
      return (file) => file.ingestionStatus.eq(FileIngestionStatus.PENDING);
    }
  }
}
