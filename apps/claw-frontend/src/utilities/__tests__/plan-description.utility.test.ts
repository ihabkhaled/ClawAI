import { describe, expect, it } from 'vitest';

import { PLAN_DESCRIPTION_TRANSLATIONS } from '@/constants/plan-description-translations.constants';
import { Locale } from '@/enums/locale.enum';
import { localizePlanDescription } from '@/utilities/plan-description.utility';

const STARTER = 'Everyday access to fast, low-cost frontier models.';
const NON_ENGLISH = Object.values(Locale).filter((locale) => locale !== Locale.EN);

describe('localizePlanDescription', () => {
  it('translates a shipped description into Arabic', () => {
    expect(localizePlanDescription(STARTER, Locale.AR)).toMatch(/\p{Script=Arabic}/u);
  });

  it('has every other language for every shipped sentence', () => {
    for (const [english, translations] of Object.entries(PLAN_DESCRIPTION_TRANSLATIONS)) {
      for (const locale of NON_ENGLISH) {
        expect(translations[locale], `${locale}: ${english}`).toBeTruthy();
        expect(translations[locale]).not.toBe(english);
      }
    }
  });

  it('leaves English and an admin rewritten text as written', () => {
    expect(localizePlanDescription(STARTER, Locale.EN)).toBe(STARTER);
    expect(localizePlanDescription('A new offer.', Locale.AR)).toBe('A new offer.');
  });
});
