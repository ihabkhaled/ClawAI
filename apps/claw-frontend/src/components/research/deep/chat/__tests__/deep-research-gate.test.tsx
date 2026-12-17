import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchGateDialog } from '@/components/research/deep/chat/deep-research-gate-dialog';
import { DeepResearchGateKind } from '@/enums/deep-research-chat.enum';
import type { DeepResearchGateView } from '@/types/deep-research-chat.types';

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
    fireEvent.click(screen.getByRole('button', { name: 'Pay $1.00 and start' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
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

  it('refuses without credit, with the top-up link and no start button', () => {
    show({
      kind: DeepResearchGateKind.NO_CREDIT,
      notices: [],
      price: '$1.00',
      priceMicroUsd: 1_000_000,
    });
    expect(screen.getAllByText('You have no credit or monthly limit').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Add credit' }).getAttribute('href')).toBe('/billing');
    expect(screen.queryByTestId('deep-research-gate-confirm')).toBeNull();
  });
});
