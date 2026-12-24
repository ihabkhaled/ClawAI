import {
  FILE_ALLOWANCE_CODES,
  FILE_NAME_BIDI_CONTROLS,
  FILE_REFUSED_ERROR_CODES,
} from '@/constants/file-card.constants';
import type { FileErrorParams } from '@/types/file-card.types';
import type { TranslateFunction } from '@/types/i18n.types';

import { fileFailureText } from './file-failure.utility';
import {
  fileAllowanceText,
  fileLimitText,
  fileReasonText,
  fileSmallestSizeText,
} from './file-reason.utility';

export { formatFileSizeForLocale } from './file-size-locale.utility';

export function displayFileName(name: string): string {
  return name.replace(FILE_NAME_BIDI_CONTROLS, '');
}

/**
 * A card button's accessible name: the word the reader sees ("Download", "Open") first, then the file it acts on, so
 * a screen-reader user can tell the cards apart and the name still holds the visible label (WCAG 2.5.3).
 */
export function fileActionName(label: string, filename: string): string {
  return `${label} ${displayFileName(filename)}`;
}

export function isRetryableFileError(code: string | null | undefined): boolean {
  return !FILE_REFUSED_ERROR_CODES.has(code ?? '');
}

/**
 * The sentence for a failure, always translated: the server's raw text is never shown. The exact reason comes first,
 * then the number behind a limit, then the sentence of the code. An unknown code gets the generic sentence with a
 * reference support can look up.
 */
export function fileErrorDetail(
  code: string | null | undefined,
  params: FileErrorParams | null | undefined,
  reference: string,
  t: TranslateFunction,
  locale?: string,
): string {
  const known = fileFailureText(code, t);
  if (known === null) {
    return t('chat.fileCard.unknownError', { id: reference });
  }
  const reason = fileReasonText(params, t);
  if (reason !== null) {
    return reason;
  }
  if (FILE_ALLOWANCE_CODES.has(code ?? '')) {
    return fileAllowanceText(params, t) ?? known;
  }
  if (code === 'LIMIT_EXCEEDED') {
    return fileLimitText(params, locale, t) ?? known;
  }
  return code === 'TARGET_SIZE_UNREACHABLE'
    ? (fileSmallestSizeText(params, locale, t) ?? known)
    : known;
}
