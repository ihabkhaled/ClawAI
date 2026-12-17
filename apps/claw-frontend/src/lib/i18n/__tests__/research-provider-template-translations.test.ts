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
      expect(text.switchOn, locale).toContain('{name}');
      expect(text.switchOff, locale).toContain('{name}');
      expect(text.vendorSetKey, locale).toContain('{vendor}');
      for (const placeholder of ['{vendor}', '{stored}', '{total}']) {
        expect(text.vendorKeyState, locale).toContain(placeholder);
      }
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
        expect(text.errors.configInvalid, locale).not.toBe(english.errors.configInvalid);
        expect(text.templatesTitle, locale).not.toBe(english.templatesTitle);
        expect(text.scopeDeep, locale).not.toBe(english.scopeDeep);
      }
    }
  });
});
