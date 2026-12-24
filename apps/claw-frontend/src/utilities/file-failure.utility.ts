import type { TranslateFunction } from '@/types/i18n.types';

const FILE_FAILURE_KEYS: ReadonlyMap<string, string> = new Map([
  ['STORAGE_TIMEOUT', 'archive.fileFailures.STORAGE_TIMEOUT'],
  ['STORAGE_FAILED', 'archive.fileFailures.STORAGE_FAILED'],
  ['CONVERSION_FAILURE', 'archive.fileFailures.CONVERSION_FAILURE'],
  ...[
    'UNSUPPORTED_FORMAT',
    'UNSUPPORTED_SOURCE',
    'SOURCE_MISSING',
    'NOT_READY',
    'EXPIRED',
    'SOURCE_CORRUPT',
    'PASSWORD_REQUIRED',
    'WRONG_PASSWORD',
    'PROTECTED_CONTENT',
    'LIMIT_EXCEEDED',
    'PLAN_LIMIT',
    'CREDIT',
    'VERIFY_FAILED',
    'SCAN_REFUSED',
    'SCANNER_UNAVAILABLE',
    'TIMEOUT',
    'BUSY',
    'ENGINE_UNAVAILABLE',
    'REFUSED_UNSAFE',
    'LINK_IS_A_PAGE',
    'BLOCKED_BY_SITE',
    'BLOCKED_ADDRESS',
    'UNREACHABLE',
    'CONVERSION_FAILED',
    'PARTIAL',
    'NO_AUDIO_TRACK',
    'NO_SUBTITLE_TRACK',
    'TARGET_SIZE_UNREACHABLE',
    'XFA_FORM',
    'NEEDS_CONFIRM',
    'FILE_EXPIRED',
    'FILE_CONTENT_UNAVAILABLE',
    'FILE_ASSET_NOT_FOUND',
    'FILE_GENERATION_NOT_FOUND',
    'FILE_GENERATION_BUSY',
    'FILE_GENERATION_NOT_RETRYABLE',
    'FILE_RETRY_LIMIT',
    'FILE_ALLOWANCE_EXHAUSTED',
    'CONTENT_TRUNCATED',
    'EMPTY_CONTENT',
  ].map((code): [string, string] => [code, `chat.fileCard.errors.${code}`]),
]);

/** Why a generated file failed, in the reader's language; null when the code is unknown (ADR-312). */
export function fileFailureText(
  errorCode: string | null | undefined,
  t: TranslateFunction,
): string | null {
  const key = FILE_FAILURE_KEYS.get(errorCode ?? '');
  return key === undefined ? null : t(key);
}
