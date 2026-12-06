import type { WatchdogLoadError } from '@/types/security-watchdog.types';

const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_UNAVAILABLE = 503;

const MESSAGE_KEY_BY_CODE: Readonly<Record<string, string>> = {
  SESSION_REVOKED: 'adminWatchdog.errors.sessionRevoked',
  PASSWORD_CHANGE_REQUIRED: 'adminWatchdog.errors.passwordChangeRequired',
  SESSION_CHECK_UNAVAILABLE: 'adminWatchdog.errors.sessionCheckUnavailable',
};

/**
 * Turns a failed watchdog request into the sentence the operator needs: the service's own error code first
 * (a revoked session and a forced password change both look like "failed to load" otherwise), then the
 * bare HTTP status, then null so the caller shows its generic section message.
 */
export function resolveWatchdogLoadError(error: unknown): WatchdogLoadError | null {
  if (error === null || typeof error !== 'object') {
    return null;
  }
  const { status, code } = error as { status?: unknown; code?: unknown };
  const httpStatus = typeof status === 'number' ? status : null;
  const errorCode = typeof code === 'string' && code.length > 0 ? code : null;
  const byCode = errorCode === null ? undefined : MESSAGE_KEY_BY_CODE[errorCode];
  let messageKey: string | null = byCode ?? null;
  if (messageKey === null) {
    if (httpStatus === HTTP_UNAUTHORIZED) {
      messageKey = 'adminWatchdog.errors.unauthorized';
    } else if (httpStatus === HTTP_FORBIDDEN) {
      messageKey = 'adminWatchdog.errors.forbidden';
    } else if (httpStatus === HTTP_UNAVAILABLE) {
      messageKey = 'adminWatchdog.errors.sessionCheckUnavailable';
    }
  }
  if (messageKey === null) {
    return null;
  }
  const detail = [httpStatus, errorCode].filter((part) => part !== null).join(' ');
  return { messageKey, detail };
}
