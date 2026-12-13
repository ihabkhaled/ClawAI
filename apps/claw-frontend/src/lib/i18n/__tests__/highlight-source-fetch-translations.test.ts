import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';

const KEYS_WITH_VALUES: Readonly<Record<string, readonly string[]>> = {
  'highlights.admin.sourceFetchQualityCap': ['{height}'],
  'highlights.admin.sourceFetchQualityCapped': ['{quality}'],
  'highlights.admin.sourceFetchCallsToday': ['{count}'],
  'highlights.admin.sourceFetchTestPlan': ['{plan}'],
  'highlights.admin.sourceFetchTestCredit': ['{amount}'],
};

const PLAIN_KEYS = [
  'highlights.admin.sourceFetchTitle',
  'highlights.admin.sourceFetchIntro',
  'highlights.admin.sourceFetchEnabled',
  'highlights.admin.sourceFetchEncryptionMissing',
  'highlights.admin.sourceFetchToken',
  'highlights.admin.sourceFetchTokenPlaceholder',
  'highlights.admin.sourceFetchTokenStoredPlaceholder',
  'highlights.admin.sourceFetchTokenHint',
  'highlights.admin.sourceFetchTokenRemove',
  'highlights.admin.sourceFetchTokenKeep',
  'highlights.admin.sourceFetchTokenRemoving',
  'highlights.admin.sourceFetchQuality',
  'highlights.admin.sourceFetchQualityHelp',
  'highlights.admin.sourceFetchQualityCapAny',
  'highlights.admin.sourceFetchMaxAttempts',
  'highlights.admin.sourceFetchMaxCalls',
  'highlights.admin.sourceFetchTimeout',
  'highlights.admin.sourceFetchTest',
  'highlights.admin.sourceFetchTestHint',
  'highlights.admin.sourceFetchTestOk',
  'highlights.admin.sourceFetchTestNoToken',
  'highlights.admin.sourceFetchTestRejected',
  'highlights.admin.sourceFetchTestUnreachable',
  'highlights.admin.sourceFetchTestError',
];

describe('paid fetch card text', () => {
  it.each(Object.values(Locale))(
    '%s has every string, keeps its values and is not English',
    (locale) => {
      for (const key of PLAIN_KEYS) {
        expect(getTranslation(locale, key), key).not.toBe(key);
      }
      for (const [key, values] of Object.entries(KEYS_WITH_VALUES)) {
        const text = getTranslation(locale, key);
        for (const value of values) {
          expect(text, key).toContain(value);
        }
      }
      if (locale !== Locale.EN) {
        expect(getTranslation(locale, 'highlights.admin.sourceFetchIntro')).not.toBe(
          getTranslation(Locale.EN, 'highlights.admin.sourceFetchIntro'),
        );
      }
    },
  );
});
