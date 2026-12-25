import { describe, expect, it } from 'vitest';

import { ar } from '@/lib/i18n/locales/ar';
import { de } from '@/lib/i18n/locales/de';
import { en } from '@/lib/i18n/locales/en';
import { es } from '@/lib/i18n/locales/es';
import { fa } from '@/lib/i18n/locales/fa';
import { fr } from '@/lib/i18n/locales/fr';
import { hi } from '@/lib/i18n/locales/hi';
import { it as italian } from '@/lib/i18n/locales/it';
import { ja } from '@/lib/i18n/locales/ja';
import { pt } from '@/lib/i18n/locales/pt';
import { ru } from '@/lib/i18n/locales/ru';
import { th } from '@/lib/i18n/locales/th';
import { zh } from '@/lib/i18n/locales/zh';

const LOCALES = { ar, de, en, es, fa, fr, hi, it: italian, ja, pt, ru, th, zh };

/** The word for "month(ly)": the credit share is of the monthly price on every term. */
const MONTHLY_WORD: Record<keyof typeof LOCALES, RegExp> = {
  ar: /الشهري/u,
  de: /Monatspreis/u,
  en: /monthly/u,
  es: /mensual/u,
  fa: /ماهانه/u,
  fr: /mensuel/u,
  hi: /मासिक/u,
  it: /mensile/u,
  ja: /月額/u,
  pt: /mensal/u,
  ru: /месячной/u,
  th: /รายเดือน/u,
  zh: /月费/u,
};

describe('credit share copy', () => {
  it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
    '%s names the monthly price and takes the percentage from the plan',
    (name) => {
      const line = LOCALES[name].marketing.pricing.paygCreditRate;
      expect(line).toMatch(MONTHLY_WORD[name]);
      expect(line).toContain('{percent}');
      expect(line).not.toMatch(/\d/u);
    },
  );
});
