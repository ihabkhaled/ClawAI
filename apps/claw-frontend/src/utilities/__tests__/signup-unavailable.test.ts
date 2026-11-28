import { describe, expect, it } from 'vitest';

import { ApiErrorCode } from '@/enums/api-error-code.enum';
import { Locale } from '@/enums/locale.enum';
import { SignupFailureReason } from '@/enums/signup-failure-reason.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { ApiClientError } from '@/services/shared/api-client';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';
import {
  classifySignupFailure,
  resolveSignupFailureCopy,
  resolveSignupFieldErrors,
} from '@/utilities/signup-failure.utility';

/** What auth-service sends: the English message must never reach the reader. */
const refusal = new ApiClientError({
  message: 'Sign-up is not available from this device',
  status: 403,
  code: 'SIGNUP_UNAVAILABLE',
});

describe('403 SIGNUP_UNAVAILABLE on sign-up', () => {
  it('has its own reason, shows the support reference, adds no links and marks no field', () => {
    expect(ApiErrorCode.SIGNUP_UNAVAILABLE).toBe('SIGNUP_UNAVAILABLE');
    expect(classifySignupFailure(refusal)).toBe(SignupFailureReason.SIGNUP_UNAVAILABLE);
    expect(resolveSignupFailureCopy(SignupFailureReason.SIGNUP_UNAVAILABLE)).toEqual({
      titleKey: 'auth.signupUnavailable.title',
      descriptionKey: 'auth.signupUnavailable.description',
      offersSignIn: false,
      showsRequestId: true,
    });
    expect(resolveSignupFieldErrors(refusal)).toEqual([]);
  });

  it('never promises a retry time, even if a Retry-After arrived', () => {
    expect(
      resolveSignupFailureCopy(SignupFailureReason.SIGNUP_UNAVAILABLE, 600),
    ).not.toHaveProperty('descriptionParams');
  });

  it('a 403 without that code is still unknown, never guessed to be this refusal', () => {
    expect(classifySignupFailure(new ApiClientError({ message: 'x', status: 403 }))).toBe(
      SignupFailureReason.UNKNOWN,
    );
  });

  it('reveals no reason in English: no device, ban, abuse, block or count (rules/43)', () => {
    const english = getDictionary(Locale.EN).auth.signupUnavailable;
    const text = `${english.title} ${english.description}`;
    expect(text).not.toMatch(/device|\bban|abuse|block|suspend|fraud|limit|too many|\d/iu);
  });

  const english = getDictionary(Locale.EN);

  it.each(Object.values(Locale))('%s says it in the reader’s language', (locale) => {
    const dictionary = getDictionary(locale);
    for (const key of ['auth.signupUnavailable.title', 'auth.signupUnavailable.description']) {
      const text = resolveTranslation(dictionary, key);
      expect(text, `${locale}:${key}`).not.toBe(key);
      expect(text.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      expect(text, `${locale}:${key}`).not.toMatch(/\{\w+\}/u);
      if (locale !== Locale.EN) {
        expect(text, `${locale}:${key} is still English`).not.toBe(
          resolveTranslation(english, key),
        );
      }
    }
  });

  it('a toast translates the code instead of printing the backend sentence', () => {
    const t = (key: string): string => resolveTranslation(getDictionary(Locale.DE), key);
    const message = resolveApiErrorMessage(refusal, t, 'fallback');
    expect(message).toBe(getDictionary(Locale.DE).auth.signupUnavailable.description);
    expect(message).not.toContain('device');
  });
});
