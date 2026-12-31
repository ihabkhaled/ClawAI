import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchPriceRules } from '@/components/billing/deep-research-price-rules';
import { DEEP_RESEARCH_RULE_TRANSLATIONS } from '@/lib/i18n/locales/deep-research-rule-translations';
import { deepResearchRuleLines, formatShare } from '@/utilities/deep-research-price-rule.utility';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, string>) =>
      `${key} ${Object.values(params ?? {}).join(' ')}`,
  }),
}));

const rule = (goodResultBps: number, fullPriceBps: number, deliveredBps = 3_000) => ({
  goodResultBps,
  fullPriceBps,
  deliveredBps,
});
const last = (key: string): string => `billing.deepResearchRule.${key}`;

describe('DeepResearchPriceRules', () => {
  it('says only what a cancel does today while the newer rule is not in force', () => {
    render(<DeepResearchPriceRules rule={null} />);

    const box = screen.getByTestId('deep-research-price-rules');
    expect(box).toHaveTextContent('billing.deepResearchRule.todayTitle');
    expect(box).toHaveTextContent('billing.deepResearchRule.today');
    expect(box).not.toHaveTextContent('billing.deepResearchRule.cancel');
    expect(box.textContent).not.toMatch(/\d/);
  });

  it('fills the shares from the settings it was given', () => {
    const { rerender } = render(<DeepResearchPriceRules rule={rule(3_000, 5_000)} />);
    expect(screen.getByTestId('deep-research-price-rules')).toHaveTextContent(
      'billing.deepResearchRule.cancelUpToFullPrice 30% 50% 30%',
    );

    rerender(<DeepResearchPriceRules rule={rule(2_000, 8_000, 4_000)} />);
    expect(screen.getByTestId('deep-research-price-rules')).toHaveTextContent('20% 80% 40%');
  });

  it.each([
    [
      rule(3_000, 5_000),
      ['cancelUpToFullPrice', 'neverRan', 'delivered', 'upToFullPrice', 'jobPrice', 'goodResult'],
    ],
    [
      rule(5_000, 5_000),
      ['cancelUpToFullPrice', 'neverRan', 'delivered', 'upToFullPrice', 'jobPrice'],
    ],
    [rule(0, 10_000), ['cancel', 'neverRan', 'delivered', 'alwaysExact']],
    [rule(3_000, 10_000), ['cancel', 'neverRan', 'delivered', 'alwaysExact', 'goodResult']],
    [rule(0, 0), ['cancelAlwaysFull', 'neverRan', 'delivered', 'alwaysFull', 'jobPrice']],
  ])('says only what is true for %j', (shares, keys) => {
    expect(deepResearchRuleLines(shares)).toEqual(keys.map(last));
  });

  it('adds the amounts and the trial line from the settings, and drops options nobody can buy', () => {
    const full = {
      ...rule(3_000, 5_000),
      limitMinMicroUsd: 1_000_000,
      limitMaxMicroUsd: 20_000_000,
      optionsPriced: false,
      trialPrices: true,
    };
    render(<DeepResearchPriceRules rule={full} />);

    const box = screen.getByTestId('deep-research-price-rules');
    expect(box).toHaveTextContent('billing.deepResearchRule.price 30% 50% 30% $1.00 $20.00');
    expect(box).toHaveTextContent('billing.deepResearchRule.trialPrices');
    expect(box).not.toHaveTextContent('billing.deepResearchRule.neverRan');
    expect(deepResearchRuleLines({ ...full, optionsPriced: true, trialPrices: false })).toEqual(
      expect.arrayContaining([last('neverRan'), last('price')]),
    );
    expect(deepResearchRuleLines({ ...full, trialPrices: false })).not.toContain(
      last('trialPrices'),
    );
  });

  it('writes the percentage the way the language does', () => {
    expect(formatShare(3_000, 'de')).toMatch(/30\s%/);
  });

  it('keeps every placeholder in all 13 languages, with no number written into the words', () => {
    const all = Object.values(DEEP_RESEARCH_RULE_TRANSLATIONS);

    expect(all).toHaveLength(13);
    for (const words of all) {
      expect(words.upToFullPrice.match(/\{fullPercent\}/g)).toHaveLength(2);
      expect(words.cancelUpToFullPrice.match(/\{fullPercent\}/g)).toHaveLength(2);
      expect(words.cancelUpToFullPrice.match(/\{successPercent\}/g)).toHaveLength(1);
      expect(words.cancelAlwaysFull.match(/\{\w+\}/g)).toEqual(['{successPercent}']);
      expect(words.goodResult).toContain('{fromPercent}');
      expect(words.delivered.match(/\{successPercent\}/g)).toHaveLength(2);
      expect(words.today).not.toMatch(/\{/);
      expect(words.price.match(/\{\w+\}/g)?.sort()).toEqual(['{maxPrice}', '{minPrice}']);
      expect(words.trialPrices).not.toMatch(/\{/);
      expect(Object.values(words).join(' ')).not.toMatch(/\d/);
    }
  });
});
