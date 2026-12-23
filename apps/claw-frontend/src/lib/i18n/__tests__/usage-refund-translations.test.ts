import { describe, expect, it } from 'vitest';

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

// "N tokens given back: a file could not be made because of a fault of ours" (ADR-319, 2026-12-23).
// The count is a plural phrase, so every language must hold the forms its own plural rules select.

const LOCALES: [string, TranslationDictionary][] = [
  ['en', en],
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

describe('billing.usage.refunded', () => {
  it.each(LOCALES)('%s has text for every plural form its language uses', (code, dictionary) => {
    const forms = dictionary.billing.usage.refunded;
    const needed = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
    for (const form of needed) {
      expect(forms[form], `${code}.${form}`).toContain('{count}');
    }
    expect(forms.other).toContain('{count}');
  });

  it.each(LOCALES.filter(([code]) => code !== 'en'))(
    '%s is a real translation, not the English text',
    (_code, dictionary) => {
      expect(dictionary.billing.usage.refunded.other).not.toBe(en.billing.usage.refunded.other);
    },
  );

  it('names a fault of ours, never the user', () => {
    expect(en.billing.usage.refunded.other).toBe(
      '{count} tokens given back: a file could not be made because of a fault of ours.',
    );
    expect(en.billing.usage.refunded.one).toBe(
      '{count} token given back: a file could not be made because of a fault of ours.',
    );
  });
});
