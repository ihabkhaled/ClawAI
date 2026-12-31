import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { REPLY_CHOICE_TRANSLATIONS } from '@/lib/i18n/locales/reply-choice-translations';
import { getTranslation } from '@/lib/i18n/translations';

describe('reply choice translations (all 13 locales)', () => {
  it.each(Object.values(Locale))('%s has every text, translated and wired in', (locale) => {
    const english = REPLY_CHOICE_TRANSLATIONS[Locale.EN];
    for (const [key, text] of Object.entries(REPLY_CHOICE_TRANSLATIONS[locale])) {
      expect(text.trim().length).toBeGreaterThan(0);
      expect(getTranslation(locale, `replyChoice.${key}`)).toBe(text);
      if (locale !== Locale.EN) {
        expect(Object.values(english)).not.toContain(text);
      }
    }
  });
});
