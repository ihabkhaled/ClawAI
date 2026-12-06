import { describe, expect, it } from 'vitest';

import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

describe('resolveWatchdogLoadError', () => {
  it.each([
    [401, 'SESSION_REVOKED', 'adminWatchdog.errors.sessionRevoked', '401 SESSION_REVOKED'],
    [
      403,
      'PASSWORD_CHANGE_REQUIRED',
      'adminWatchdog.errors.passwordChangeRequired',
      '403 PASSWORD_CHANGE_REQUIRED',
    ],
    [
      503,
      'SESSION_CHECK_UNAVAILABLE',
      'adminWatchdog.errors.sessionCheckUnavailable',
      '503 SESSION_CHECK_UNAVAILABLE',
    ],
  ])('explains %s %s', (status, code, messageKey, detail) => {
    expect(resolveWatchdogLoadError({ status, code })).toEqual({ messageKey, detail });
  });

  it('falls back to the HTTP status when there is no known code', () => {
    expect(resolveWatchdogLoadError({ status: 401 })).toEqual({
      messageKey: 'adminWatchdog.errors.unauthorized',
      detail: '401',
    });
    expect(resolveWatchdogLoadError({ status: 403, code: 'OTHER' })?.messageKey).toBe(
      'adminWatchdog.errors.forbidden',
    );
  });

  it('is null for anything else, so the section shows its generic failure', () => {
    expect(resolveWatchdogLoadError(new Error('boom'))).toBeNull();
    expect(resolveWatchdogLoadError(null)).toBeNull();
    expect(resolveWatchdogLoadError({ status: 500 })).toBeNull();
  });
});
