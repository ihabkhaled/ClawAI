import { describe, expect, it } from 'vitest';

import { RESEARCH_RUN_ERROR_KEYS } from '@/constants/research.constants';
import { ar } from '@/lib/i18n/locales/ar';
import { de } from '@/lib/i18n/locales/de';
import { en } from '@/lib/i18n/locales/en';
import { es } from '@/lib/i18n/locales/es';
import { fa } from '@/lib/i18n/locales/fa';
import { fr } from '@/lib/i18n/locales/fr';
import { hi } from '@/lib/i18n/locales/hi';
import { it as itLocale } from '@/lib/i18n/locales/it';
import { ja } from '@/lib/i18n/locales/ja';
import { pt } from '@/lib/i18n/locales/pt';
import { ru } from '@/lib/i18n/locales/ru';
import { th } from '@/lib/i18n/locales/th';
import { zh } from '@/lib/i18n/locales/zh';
import type { TranslationDictionary } from '@/types/i18n.types';

// research-service names a failed run's reason as `research.runError.<CODE>`. The set of keys the
// app trusts is written out in full in RESEARCH_RUN_ERROR_KEYS; this test checks that each one has
// a sentence in every language, and that no language copies the English one.
const LOCALES: [string, TranslationDictionary][] = [
  ['ar', ar],
  ['de', de],
  ['es', es],
  ['fa', fa],
  ['fr', fr],
  ['hi', hi],
  ['it', itLocale],
  ['ja', ja],
  ['pt', pt],
  ['ru', ru],
  ['th', th],
  ['zh', zh],
];

const CODES = [...RESEARCH_RUN_ERROR_KEYS].map((key) => key.replace('research.runError.', ''));

describe('research run failure sentences', () => {
  it('lists the eleven codes research-service sends', () => {
    expect(CODES).toHaveLength(11);
  });

  it.each(CODES)('has an English sentence for %s without a placeholder', (code) => {
    const text = (en.research.runError as Record<string, string>)[code];
    expect(text).toBeTypeOf('string');
    expect(text).not.toMatch(/[{}]/);
  });

  describe.each(LOCALES)('%s', (localeName, dictionary) => {
    it.each(CODES)('translates %s', (code) => {
      const text = (dictionary.research.runError as Record<string, string>)[code];
      const english = (en.research.runError as Record<string, string>)[code];
      expect(text, `${localeName}: research.runError.${code}`).toBeTypeOf('string');
      expect(text).not.toBe('');
      expect(text).not.toBe(english);
    });
  });
});
