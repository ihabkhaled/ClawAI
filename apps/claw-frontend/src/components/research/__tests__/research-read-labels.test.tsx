import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { NARRATION_TRANSLATIONS } from '@/lib/i18n/locales/narration-translations';
import { RESEARCH_NOTICE_TRANSLATIONS } from '@/lib/i18n/locales/research-notice-translations';
import { researchToolsLabel } from '@/utilities/research-evidence-label.utility';

const LOCALES = Object.values(Locale);
const TOOLS = ['web_search', 'web_fetch', 'web_extract'];

describe('how a source was read', () => {
  it.each(LOCALES)('%s names the method as a label, not a second "read via"', (locale) => {
    const label = NARRATION_TRANSLATIONS[locale].strategyLabel;
    const source = RESEARCH_NOTICE_TRANSLATIONS[locale].sources.fetch;

    expect(label).toMatch(/[:：]$/u);
    expect(label).not.toBe(source);
    if (locale !== Locale.EN) {
      expect(label).not.toBe(NARRATION_TRANSLATIONS.en.strategyLabel);
    }
  });

  it('does not repeat "عبر" between the Arabic label and a method name', () => {
    const arabic = NARRATION_TRANSLATIONS.ar;

    expect(arabic.strategyLabel).not.toContain('عبر');
    expect(arabic.strategyHeadlessBrowser).not.toContain('عبر');
  });
});

describe('the tools of a run', () => {
  const t = (key: string): string => key.split('.').at(-1) ?? key;

  it.each(LOCALES)('%s joins them the way the language writes a list', (locale) => {
    const expected = new Intl.ListFormat(locale, { type: 'conjunction' }).format([
      'webSearch',
      'pageRead',
      'extract',
    ]);

    expect(researchToolsLabel(TOOLS, t, locale)).toBe(expected);
  });

  it('uses no Latin comma in Arabic, Japanese or Chinese', () => {
    for (const locale of [Locale.AR, Locale.JA, Locale.ZH]) {
      expect(researchToolsLabel(TOOLS, t, locale)).not.toContain(', ');
    }
  });

  it('still shows a dash for a run that used no tool', () => {
    expect(researchToolsLabel([], t, Locale.AR)).toBe('—');
  });
});
