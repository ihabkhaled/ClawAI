import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS } from '@/lib/i18n/locales/research-provider-template-translations';

const LOCALES = Object.values(Locale);

describe('research provider template translations', () => {
  it('has all 13 languages', () => {
    expect(LOCALES).toHaveLength(13);
    for (const locale of LOCALES) {
      expect(RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[locale]).toBeDefined();
    }
  });

  it('keeps the placeholders in every language', () => {
    for (const locale of LOCALES) {
      const text = RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[locale];
      expect(text.tryTitle, locale).toContain('{query}');
      expect(text.tryOk, locale).toContain('{ms}');
      expect(text.vendorSaved, locale).toContain('{count}');
      expect(text.duplicateTitle, locale).toContain('{name}');
      expect(text.archiveShared, locale).toContain('{names}');
    }
  });

  it('has no empty string and does not copy English into another language', () => {
    const english = RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[Locale.EN];
    for (const locale of LOCALES) {
      const text = RESEARCH_PROVIDER_TEMPLATE_TRANSLATIONS[locale];
      expect(JSON.stringify(text), locale).not.toContain('""');
      if (locale !== Locale.EN) {
        expect(text.dialogTitle, locale).not.toBe(english.dialogTitle);
        expect(text.errors.nameTaken, locale).not.toBe(english.errors.nameTaken);
      }
    }
  });
});
