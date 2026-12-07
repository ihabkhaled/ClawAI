import { HighlightUploadPhase, HighlightUploadProblemKind } from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import type { HighlightUploadProblem, HighlightUploadState } from '@/types/highlight-upload.types';
import {
  formatHighlightUploadBytes,
  highlightUploadErrorMessage,
} from '@/utilities/highlight-upload.utility';

/** `5h 02m`, `4h`, `45m`, in the reader's language. */
export function formatHighlightLength(minutes: number, t: TranslateFunction): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return t('highlights.upload.duration.minutes', { minutes: rest });
  }
  return rest === 0
    ? t('highlights.upload.duration.hours', { hours })
    : t('highlights.upload.duration.hoursMinutes', {
        hours,
        minutes: String(rest).padStart(2, '0'),
      });
}

/** The file's length is never shown as equal to the limit it exceeds. */
function tooLong(problem: HighlightUploadProblem, t: TranslateFunction): string {
  const limit = Math.floor((problem.limit ?? 0) / 60);
  const value = Math.max(Math.round((problem.value ?? 0) / 60), limit + 1);
  return t('highlights.upload.errors.tooLongExact', {
    length: formatHighlightLength(value, t),
    limit: formatHighlightLength(limit, t),
  });
}

export function highlightUploadProblemMessage(
  problem: HighlightUploadProblem | null,
  t: TranslateFunction,
  maxSeconds: number | null,
): string | null {
  if (problem === null) {
    return null;
  }
  const size = { width: problem.width ?? 0, height: problem.height ?? 0 };
  switch (problem.kind) {
    case HighlightUploadProblemKind.SERVER_CODE:
      return highlightUploadErrorMessage(problem.code ?? null, t, maxSeconds);
    case HighlightUploadProblemKind.WRONG_TYPE:
      return t('highlights.upload.errors.wrongType');
    case HighlightUploadProblemKind.FILE_TOO_BIG:
      return t('highlights.upload.errors.fileTooBig', {
        size: formatHighlightUploadBytes(problem.value ?? 0),
        max: formatHighlightUploadBytes(problem.limit ?? 0),
      });
    case HighlightUploadProblemKind.UNSUPPORTED:
      return t('highlights.upload.errors.unsupported');
    case HighlightUploadProblemKind.TOO_LONG:
      return tooLong(problem, t);
    case HighlightUploadProblemKind.TOO_TALL:
      return t('highlights.upload.errors.tooTall', { ...size, max: problem.limit ?? 0 });
    case HighlightUploadProblemKind.TOO_MANY_PIXELS:
      return t('highlights.upload.errors.tooManyPixels', {
        ...size,
        max: (problem.limit ?? 0).toLocaleString(),
      });
    case HighlightUploadProblemKind.FILE_GONE:
      return t('highlights.upload.errors.fileGone');
    case HighlightUploadProblemKind.SERVER_GONE:
      return t('highlights.upload.errors.serverGone');
    case HighlightUploadProblemKind.EXPIRED:
      return t('highlights.upload.errors.expired');
    case HighlightUploadProblemKind.WRONG_FILE:
      return t('highlights.upload.errors.wrongFile');
    case HighlightUploadProblemKind.OTHER_TAB:
      return t('highlights.upload.errors.otherTab');
  }
}

/** A date and time in the reader's own format (a kept upload can end tomorrow). */
export function formatHighlightKeptUntil(isoDate: string): string {
  const date = new Date(isoDate);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString(undefined, {
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
}

/** One short line about where the upload is. */
export function highlightUploadStatusText(
  state: Pick<HighlightUploadState, 'phase' | 'progress' | 'percent'>,
  t: TranslateFunction,
): string {
  switch (state.phase) {
    case HighlightUploadPhase.IDLE:
      return '';
    case HighlightUploadPhase.PREFLIGHT:
      return t('highlights.upload.preflight');
    case HighlightUploadPhase.STARTING:
      return t('highlights.upload.starting');
    case HighlightUploadPhase.UPLOADING:
      return t('highlights.upload.uploading', { percent: state.progress?.percent ?? 0 });
    case HighlightUploadPhase.PAUSED:
      return t('highlights.upload.paused');
    case HighlightUploadPhase.WAITING:
      return t('highlights.upload.waiting');
    case HighlightUploadPhase.NEEDS_FILE:
      return t('highlights.upload.unfinished', { percent: state.percent ?? 0 });
    case HighlightUploadPhase.CHECKING:
      return t('highlights.upload.checking');
    case HighlightUploadPhase.READY:
      return t('highlights.upload.ready');
    case HighlightUploadPhase.FAILED:
      return t('highlights.upload.failed');
  }
}
