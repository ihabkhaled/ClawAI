import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { ANSWER_PICTURES_TRANSLATIONS } from '@/lib/i18n/locales/answer-pictures-translations';
import { getTranslation } from '@/lib/i18n/translations';

describe('picture card translations (all 13 locales)', () => {
  it.each(Object.values(Locale))('%s has every text, translated and wired in', (locale) => {
    const english = Object.values(ANSWER_PICTURES_TRANSLATIONS[Locale.EN]);
    for (const [key, text] of Object.entries(ANSWER_PICTURES_TRANSLATIONS[locale])) {
      expect(text.trim().length).toBeGreaterThan(0);
      expect(getTranslation(locale, `answerPictures.${key}`)).toBe(text);
      if (locale !== Locale.EN) {
        expect(english).not.toContain(text);
      }
    }
  });
});
