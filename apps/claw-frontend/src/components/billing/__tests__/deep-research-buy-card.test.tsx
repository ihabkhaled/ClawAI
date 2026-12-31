import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchBuyCard } from '@/components/billing/deep-research-buy-card';
import { translateDeepChat } from '@/components/research/deep/chat/__tests__/deep-chat-i18n.mock';
import type { DeepResearchBuyState } from '@/types/deep-research-jobs.types';

const buyMock = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/research/use-deep-research-buy', () => ({ useDeepResearchBuy: buyMock }));
const ruleMock = vi.hoisted(() => vi.fn((): unknown => null));
vi.mock('@/hooks/billing/use-pricing-stage-notice', () => ({
  useDeepResearchPublicRule: ruleMock,
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', dir: 'ltr', t: translateDeepChat }),
}));
vi.mock('next/link', () => ({
  default: ({ children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a {...rest}>{children}</a>
  ),
}));

const state = (over: Partial<DeepResearchBuyState> = {}): DeepResearchBuyState => ({
  offered: true,
  choice: {
    minMicroUsd: 1_000_000,
    maxMicroUsd: 20_000_000,
    initialMicroUsd: 2_000_000,
  },
  value: 2_000_000,
  onChange: vi.fn(),
  hasNoCredit: false,
  ...over,
});

describe('the Buy Deep research card', () => {
  it('draws nothing when the server offers no budget (admin, older server, feature off)', () => {
    buyMock.mockReturnValue(state({ offered: false, choice: null }));
    const { container } = render(<DeepResearchBuyCard />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says a service fee applies without naming a percent', () => {
    buyMock.mockReturnValue(state());
    render(<DeepResearchBuyCard />);
    const card = screen.getByTestId('deep-research-buy').textContent;
    expect(card).toContain('A service fee applies to what is spent.');
    expect(card).not.toMatch(/%|\{fee\}/);
  });

  it('says the cancel and option rule only once it is in force', () => {
    buyMock.mockReturnValue(state());
    ruleMock.mockReturnValue(null);
    const { rerender } = render(<DeepResearchBuyCard />);
    const before = screen.getByTestId('deep-research-price-rules').textContent;

    ruleMock.mockReturnValue({ goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: 3_000 });
    rerender(<DeepResearchBuyCard />);
    expect(screen.getByTestId('deep-research-price-rules').textContent).not.toBe(before);
  });

  it('hands the picked budget to the Deep research page', () => {
    buyMock.mockReturnValue(state({ value: 3_000_000 }));
    render(<DeepResearchBuyCard />);
    expect(screen.getByTestId('deep-research-buy-cta').getAttribute('href')).toBe(
      '/deep-research?budget=3000000',
    );
  });

  it('points to the top-up when credit does not reach the smallest budget', () => {
    buyMock.mockReturnValue(state({ choice: null, hasNoCredit: true }));
    render(<DeepResearchBuyCard />);
    expect(screen.queryByTestId('deep-research-buy-cta')).toBeNull();
    expect(screen.getByText('Add credit to buy a Deep research.')).toBeTruthy();
  });
});
