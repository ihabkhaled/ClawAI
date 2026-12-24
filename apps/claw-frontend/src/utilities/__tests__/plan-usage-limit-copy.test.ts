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

describe('plan usage limit copy', () => {
  it.each(Object.entries(LOCALES))('%s shows no cost, money or number', (_name, locale) => {
    const lines = [
      locale.chat.limits.planUsageTitle,
      locale.chat.limits.planUsageBody,
      locale.chat.errors.planUsageLimitReached,
    ];

    for (const line of lines) {
      expect(line.length).toBeGreaterThan(0);
      expect(line).not.toMatch(/\$|usd|dollar|cost|ceiling|\d/i);
    }
  });
});
