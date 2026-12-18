import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { translateDeepChat } from '@/components/research/deep/chat/__tests__/deep-chat-i18n.mock';
import { DeepResearchGateDialog } from '@/components/research/deep/chat/deep-research-gate-dialog';
import { DeepResearchConsentDialog } from '@/components/research/deep/deep-research-consent-dialog';
import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import type { DeepResearchBudgetChoice } from '@/types/deep-research-chat.types';

vi.mock('@/lib/i18n', async () =>
  (
    await import('@/components/research/deep/chat/__tests__/deep-chat-i18n.mock')
  ).deepChatI18nModule(),
);
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const choice: DeepResearchBudgetChoice = {
  minMicroUsd: 1_000_000,
  maxMicroUsd: 10_000_000,
  initialMicroUsd: 2_000_000,
  marginBps: 1060,
};

const drag = (value: number): void => {
  fireEvent.change(screen.getByTestId('deep-research-budget-range'), {
    target: { value: String(value) },
  });
};

describe('consent dialog with a budget', () => {
  const show = (onConfirm = vi.fn()) => {
    render(
      <DeepResearchConsentDialog
        t={translateDeepChat}
        locale="en"
        open
        budget={choice}
        price="$1.00"
        isStarting={false}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    return onConfirm;
  };

  it('starts at the server default and shows the range and the fee', () => {
    show();
    expect(screen.getByTestId('deep-research-budget-value').textContent).toBe('$2.00');
    expect(screen.getByText('From $1.00 to $10.00')).toBeTruthy();
    expect(screen.getAllByText(/10\.6%/).length).toBeGreaterThan(0);
  });

  it('confirms with the amount the person picked, not the flat price', () => {
    const onConfirm = show();
    drag(5_000_000);
    fireEvent.click(screen.getByTestId('deep-research-consent-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(5_000_000);
  });

  it('says it is an extra job with its own budget when included jobs are left, not that they are used', () => {
    render(
      <DeepResearchConsentDialog
        t={translateDeepChat}
        locale="en"
        open
        budget={choice}
        extraJob
        price="$1.00"
        isStarting={false}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/extra Deep research with its own budget/i)).toBeTruthy();
    expect(screen.queryByText(/included jobs for this month are used/i)).toBeNull();
  });

  it('still says the included jobs are used when they are', () => {
    show();
    expect(screen.getByText(/included jobs for this month are used/i)).toBeTruthy();
  });

  it('keeps the flat price and confirms without a budget when the server sent no terms', () => {
    const onConfirm = vi.fn();
    render(
      <DeepResearchConsentDialog
        t={translateDeepChat}
        locale="en"
        open
        budget={null}
        price="$1.00"
        isStarting={false}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('deep-research-budget')).toBeNull();
    fireEvent.click(screen.getByTestId('deep-research-consent-confirm'));
    expect(onConfirm).toHaveBeenCalledWith(undefined);
  });
});

describe('chat gate with a budget', () => {
  const paid = {
    kind: DeepResearchGateKind.PAID,
    notices: [],
    price: '$2.00',
    priceMicroUsd: 2_000_000,
    budget: choice,
  };

  it('sends the picked budget as the choice', () => {
    const onConfirm = vi.fn();
    render(<DeepResearchGateDialog gate={paid} open onConfirm={onConfirm} onClose={vi.fn()} />);
    drag(7_000_000);
    fireEvent.click(screen.getByTestId('deep-research-gate-confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ budgetMicroUsd: 7_000_000 });
  });

  it('keeps the picked budget when the smaller report is chosen', () => {
    const onConfirm = vi.fn();
    render(
      <DeepResearchGateDialog
        gate={{ ...paid, smallerReportOffered: true }}
        open
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    drag(3_000_000);
    fireEvent.click(screen.getByTestId('deep-research-gate-smaller'));
    expect(onConfirm).toHaveBeenCalledWith({ smallerReport: true, budgetMicroUsd: 3_000_000 });
  });
});
