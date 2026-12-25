// The top-up dialog shows this note with no values, so a placeholder would reach the screen as "{price}".
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';

const KEY = 'billing.credit.faceValueNote';

describe('the face value note on the credit top-up dialog', () => {
  it.each(Object.values(Locale))('%s reads in full without any value', (locale) => {
    const text = resolveTranslation(getDictionary(locale), KEY);

    expect(text).not.toBe(KEY);
    expect(text).not.toContain('{');
  });
});
