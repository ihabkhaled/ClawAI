import { DeepResearchPriceLineKey } from '@claw/shared-types';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchGateDialog } from '@/components/research/deep/chat/deep-research-gate-dialog';
import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import type { DeepResearchGateView } from '@/types/deep-research-chat.types';

vi.mock('@/components/billing/portal-deep-research-price-rules', () => ({
  PortalDeepResearchPriceRules: () => <aside data-testid="deep-research-price-rules" />,
}));
vi.mock('@/components/billing/portal-pricing-stage-notice', () => ({
  PortalPricingStageNotice: () => <aside data-testid="pricing-stage-notice" />,
}));

vi.mock('@/lib/i18n', async () => (await import('./deep-chat-i18n.mock')).deepChatI18nModule());
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const show = (gate: DeepResearchGateView) => {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(<DeepResearchGateDialog gate={gate} open onConfirm={onConfirm} onClose={onClose} />);
  return { onConfirm, onClose };
};

describe('Deep research gate', () => {
  it('asks for the paid confirmation with the price, and confirms once', () => {
    const { onConfirm } = show({
      kind: DeepResearchGateKind.PAID,
      notices: [],
      price: '$1.00',
      priceMicroUsd: 1_000_000,
    });
    expect(screen.getByText('This one costs $1.00 from your credit')).toBeTruthy();
    expect(screen.getByTestId('deep-research-price-rules')).toBeTruthy();
    expect(screen.getByTestId('pricing-stage-notice')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pay $1.00 and start' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('shows the quoted options and retention, and confirms with what was ticked', () => {
    const { onConfirm } = show({
      kind: DeepResearchGateKind.PAID,
      notices: [],
      price: '$2.00',
      priceMicroUsd: 2_000_000,
      budget: { minMicroUsd: 1_000_000, maxMicroUsd: 5_000_000, initialMicroUsd: 1_000_000 },
      quote: {
        policyVersion: 2,
        options: [
          { key: DeepResearchPriceLineKey.SECOND_REVIEW, priceMicroUsd: 500_000, plannedUnits: 1 },
        ],
        limit: { minMicroUsd: 1_000_000, maxMicroUsd: 5_000_000, suggestedMicroUsd: 1_000_000 },
        creditAvailableMicroUsd: 5_000_000,
        retentionDays: 30,
      },
    });
    expect(screen.getByTestId('deep-research-retention')).toBeTruthy();
    fireEvent.click(
      screen.getByTestId(`deep-research-option-${DeepResearchPriceLineKey.SECOND_REVIEW}`),
    );
    fireEvent.click(screen.getByTestId('deep-research-gate-confirm'));
    // The ticked extra raises the smallest budget by its price.
    expect(onConfirm).toHaveBeenCalledWith({
      budgetMicroUsd: 1_500_000,
      deepResearchOptions: [
        { key: DeepResearchPriceLineKey.SECOND_REVIEW, priceMicroUsd: 500_000, plannedUnits: 1 },
      ],
    });
  });

  it('shows warnings and lets the user start anyway or cancel', () => {
    const { onClose } = show({
      kind: DeepResearchGateKind.WARN,
      notices: [{ key: 'deepResearchChat.gate.weakModel' }],
      price: null,
      priceMicroUsd: null,
    });
    expect(screen.getByText(/may be too small for a long report/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start anyway' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('offers the smaller report only when the server said it fits, and confirms with that choice', () => {
    const { onConfirm } = show({
      kind: DeepResearchGateKind.WARN,
      notices: [{ key: 'deepResearchChat.gate.allowanceShort' }],
      price: null,
      priceMicroUsd: null,
      smallerReportOffered: true,
    });
    fireEvent.click(screen.getByTestId('deep-research-gate-smaller'));
    expect(onConfirm).toHaveBeenCalledWith({ smallerReport: true });
    fireEvent.click(screen.getByTestId('deep-research-gate-confirm'));
    expect(onConfirm).toHaveBeenLastCalledWith();
  });

  it('shows the words of the report, the smaller one with its words, and other models as one click', () => {
    const { onConfirm } = show({
      kind: DeepResearchGateKind.WARN,
      notices: [
        { key: 'deepResearchChat.gate.allowanceShort' },
        { key: 'deepResearchChat.gate.slowStreaming' },
      ],
      price: null,
      priceMicroUsd: null,
      reportWords: 12000,
      smallerReportOffered: true,
      smallerReportWords: 4000,
      otherModels: [{ provider: 'p', model: 'big-writer', estimatedTokens: 50000 }],
    });
    expect(screen.getByTestId('deep-research-gate-words').textContent).toContain('12,000 words');
    expect(screen.getByText(/streams slowly/)).toBeTruthy();
    expect(screen.getByTestId('deep-research-gate-smaller').textContent).toContain('4,000 words');
    fireEvent.click(screen.getByTestId('deep-research-gate-other-model'));
    expect(onConfirm).toHaveBeenCalledWith({ model: { provider: 'p', model: 'big-writer' } });
  });

  it('shows no smaller-report button when the server did not offer one', () => {
    show({
      kind: DeepResearchGateKind.WARN,
      notices: [{ key: 'deepResearchChat.gate.allowanceShort' }],
      price: null,
      priceMicroUsd: null,
    });
    expect(screen.queryByTestId('deep-research-gate-smaller')).toBeNull();
  });

  it('refuses without credit, with the top-up link and no start button', () => {
    show({
      kind: DeepResearchGateKind.NO_CREDIT,
      notices: [],
      price: '$1.00',
      priceMicroUsd: 1_000_000,
    });
    expect(screen.getAllByText('You have no credit or monthly limit').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Add credit' }).getAttribute('href')).toBe(
      '/plan?topup=open',
    );
    expect(screen.queryByTestId('deep-research-price-rules')).toBeNull();
    expect(screen.queryByTestId('deep-research-gate-confirm')).toBeNull();
  });
});
