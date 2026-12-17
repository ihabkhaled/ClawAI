import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { RESEARCH_PROVIDER_EDIT_TRANSLATIONS } from '@/lib/i18n/locales/research-provider-edit-translations';

const LOCALES = Object.values(Locale);

describe('research provider edit translations', () => {
  it('has all 13 languages', () => {
    expect(LOCALES).toHaveLength(13);
    for (const locale of LOCALES) {
      expect(RESEARCH_PROVIDER_EDIT_TRANSLATIONS[locale]).toBeDefined();
    }
  });

  it('keeps the {ms} and {name} placeholders in every language', () => {
    for (const locale of LOCALES) {
      const text = RESEARCH_PROVIDER_EDIT_TRANSLATIONS[locale];
      expect(text.testOk, locale).toContain('{ms}');
      expect(text.deleteTitle, locale).toContain('{name}');
    }
  });

  it('has no empty string and no English copy outside English where the words differ', () => {
    const english = JSON.stringify(RESEARCH_PROVIDER_EDIT_TRANSLATIONS[Locale.EN].errors);
    for (const locale of LOCALES) {
      const flat = JSON.stringify(RESEARCH_PROVIDER_EDIT_TRANSLATIONS[locale]);
      expect(flat, locale).not.toContain('""');
      if (locale !== Locale.EN) {
        expect(JSON.stringify(RESEARCH_PROVIDER_EDIT_TRANSLATIONS[locale].errors), locale).not.toBe(
          english,
        );
      }
    }
  });
});
