import type { TranslateFunction } from '@/types/i18n.types';

const FILE_FAILURE_KEYS: ReadonlyMap<string, string> = new Map([
  ['STORAGE_TIMEOUT', 'archive.fileFailures.STORAGE_TIMEOUT'],
  ['STORAGE_FAILED', 'archive.fileFailures.STORAGE_FAILED'],
  ['CONVERSION_FAILURE', 'archive.fileFailures.CONVERSION_FAILURE'],
]);

/** Why a generated file failed, in the reader's language; null keeps the server's text (ADR-312). */
export function fileFailureText(
  errorCode: string | null | undefined,
  t: TranslateFunction,
): string | null {
  const key = FILE_FAILURE_KEYS.get(errorCode ?? '');
  return key === undefined ? null : t(key);
}
