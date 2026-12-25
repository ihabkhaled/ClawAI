import type { PaygWalletSnapshot } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import type { TranslateFunction } from '@/types/i18n.types';
import { formatGrantReset } from '@/utilities/credit.utility';

const LOCALES = { ar, de, en, es, fa, fr, hi, it: italian, ja, pt, ru, th, zh };

const t = ((key: string, params?: Record<string, string>) =>
  params ? `${key}|${params['date'] ?? ''}` : key) as TranslateFunction;

const wallet = (grantResetsAt: string, periodGrantMicroUsd = 5_000_000): PaygWalletSnapshot =>
  ({ grantResetsAt, periodGrantMicroUsd }) as PaygWalletSnapshot;

describe('formatGrantReset', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const NEXT = '2027-01-10T12:00:00Z';
  const read = (resets: string, planEndsAt?: string | null): string =>
    formatGrantReset(wallet(resets), 'en', t, planEndsAt);

  it('names the reset day when the plan goes on past it', () => {
    expect(read(NEXT, '2027-06-10T12:00:00Z')).toBe('billing.credit.resetsOn|Jan 10, 2027');
  });

  it('names the reset day without a subscription', () => {
    expect(read(NEXT, null)).toBe('billing.credit.resetsOn|Jan 10, 2027');
    expect(read(NEXT)).toBe('billing.credit.resetsOn|Jan 10, 2027');
  });

  it('shows no past day in the grace days', () => {
    expect(read('2026-12-22T12:00:00Z', '2026-12-22T12:00:00Z')).toBe(
      'billing.credit.nextWithPayment',
    );
  });

  it('says the plan ends in the last paid month', () => {
    expect(read(NEXT, NEXT)).toBe('billing.credit.planEndsOn|Jan 10, 2027');
  });

  it('says the plan ends when it ends before the next reset', () => {
    expect(read(NEXT, '2027-01-03T12:00:00Z')).toBe('billing.credit.planEndsOn|Jan 3, 2027');
  });

  it('ignores a plan end that is past or unreadable', () => {
    expect(read(NEXT, '2026-12-01T12:00:00Z')).toBe('billing.credit.resetsOn|Jan 10, 2027');
    expect(read(NEXT, 'nonsense')).toBe('billing.credit.resetsOn|Jan 10, 2027');
  });

  it('says nothing about a date without a monthly grant', () => {
    expect(formatGrantReset(wallet(NEXT, 0), 'en', t, NEXT)).toBe('billing.credit.neverExpires');
  });
});

/** The old words for "with your billing period", which token windows never did. */
const OLD_PERIOD_WORDS: Record<keyof typeof LOCALES, RegExp> = {
  ar: /فترة فوترتك/u,
  de: /Abrechnungszeitraum/u,
  en: /billing period/u,
  es: /periodo de facturación/u,
  fa: /دوره صورتحساب/u,
  fr: /période de facturation/u,
  hi: /बिलिंग अवधि/u,
  it: /ciclo di fatturazione/u,
  ja: /請求期間/u,
  pt: /período de faturamento/u,
  ru: /расчётным периодом/u,
  th: /ช่วงเวลาที่เรียกเก็บเงิน/u,
  zh: /计费周期/u,
};

/** Lost plan credit, then kept bought credit. */
const END_NOW_WORDS: Record<keyof typeof LOCALES, readonly [RegExp, RegExp]> = {
  ar: [/ستفقد ما تبقى من رصيد الخطة/u, /اشتريته فيبقى/u],
  de: [/Tarifguthaben verfällt/u, /Gekauftes Guthaben bleibt/u],
  en: [/plan credit you have left is lost/u, /Credit you bought stays/u],
  es: [/crédito del plan que te quede se pierde/u, /que compraste se conserva/u],
  fa: [/طرح از بین می‌رود/u, /خریده‌اید باقی می‌ماند/u],
  fr: [/crédit du forfait restant est perdu/u, /que vous avez acheté est conservé/u],
  hi: [/क्रेडिट खत्म हो जाएगा/u, /खरीदा हुआ क्रेडिट बना रहेगा/u],
  it: [/credito del piano rimasto va perso/u, /che hai acquistato resta/u],
  ja: [/プランのクレジットは失われます/u, /購入したクレジットは残ります/u],
  pt: [/crédito do plano que restar é perdido/u, /que você comprou permanece/u],
  ru: [/кредит тарифа сгорит/u, /кредит сохранится/u],
  th: [/แพ็กเกจที่เหลือจะหายไป/u, /ที่คุณซื้อไว้ยังคงอยู่/u],
  zh: [/套餐剩余额度将作废/u, /购买的额度会保留/u],
};

describe('plan end and reset copy', () => {
  it.each(Object.entries(LOCALES))('%s has the two new credit card lines', (_name, locale) => {
    expect(locale.billing.credit.planEndsOn).toContain('{date}');
    expect(locale.billing.credit.nextWithPayment).not.toContain('{date}');
  });

  it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
    '%s no longer ties monthly allowances to the billing period',
    (name) => {
      expect(LOCALES[name].marketing.faqPage.usageLimits.limitReachedA).not.toMatch(
        OLD_PERIOD_WORDS[name],
      );
    },
  );

  it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
    '%s warns on ending now that plan credit is lost and bought credit stays',
    (name) => {
      const [lost, kept] = END_NOW_WORDS[name];
      expect(LOCALES[name].billing.remove.description).toMatch(lost);
      expect(LOCALES[name].billing.remove.description).toMatch(kept);
    },
  );
});
