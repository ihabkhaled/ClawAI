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

/** The word each language uses for the credit a user buys. */
const CREDIT_WORD: Record<keyof typeof LOCALES, RegExp> = {
  ar: /رصيد/u,
  de: /Guthaben/u,
  en: /credit/iu,
  es: /crédito/iu,
  fa: /اعتبار/u,
  fr: /crédit/iu,
  hi: /क्रेडिट/u,
  it: /credito/iu,
  ja: /クレジット/u,
  pt: /crédito/iu,
  ru: /кредит/iu,
  th: /เครดิต/u,
  zh: /充值/u,
};

describe('plan usage limit copy', () => {
  it.each(Object.entries(LOCALES))('%s shows no cost, money or number', (_name, locale) => {
    const lines = [
      locale.chat.limits.planUsageTitle,
      locale.chat.limits.planUsageBody,
      locale.chat.errors.planUsageLimitReached,
      locale.chat.limits.planUsageBodyDated,
    ];

    for (const line of lines) {
      expect(line.length).toBeGreaterThan(0);
      expect(line).not.toMatch(/\$|usd|dollar|cost|ceiling|\d/i);
    }
  });

  it.each(Object.entries(LOCALES))('%s names credit only in the credit texts', (name, locale) => {
    const word = CREDIT_WORD[name as keyof typeof LOCALES];
    const pairs = [
      [locale.chat.limits.planUsageBodyCredit, locale.chat.limits.planUsageBody],
      [locale.chat.limits.planUsageBodyCreditDated, locale.chat.limits.planUsageBodyDated],
      [locale.chat.errors.planUsageLimitReachedCredit, locale.chat.errors.planUsageLimitReached],
    ] as const;
    for (const [withCredit, without] of pairs) {
      expect(withCredit).toMatch(word);
      expect(withCredit).not.toMatch(/\$|usd|dollar|cost|ceiling|\d/i);
      expect(without).not.toMatch(word);
    }
  });
});

describe('the month the limit resets in', () => {
  it.each(Object.entries(LOCALES))('%s puts the date only in the dated texts', (_name, locale) => {
    const { limits } = locale.chat;
    expect(limits.planUsageBodyDated).toContain('{date}');
    expect(limits.planUsageBodyCreditDated).toContain('{date}');
    expect(limits.planUsageBody).not.toContain('{date}');
    expect(limits.planUsageBodyCredit).not.toContain('{date}');
  });
});
