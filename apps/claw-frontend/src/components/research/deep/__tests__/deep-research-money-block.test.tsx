import { DeepResearchPriceLineKey, type DeepResearchMoneyView } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchMoneyBlock } from '@/components/research/deep/deep-research-money-block';
import { DeepResearchPauseReason } from '@/enums/deep-research.enum';
import { deepMoneyLinesOf, deepMoneyViewOf } from '@/utilities/deep-research-money.utility';

vi.mock('@/lib/i18n', async () =>
  (
    await import('@/components/research/deep/chat/__tests__/deep-chat-i18n.mock')
  ).deepChatI18nModule(),
);

const money: DeepResearchMoneyView = {
  limitMicroUsd: 9_000_000,
  usedMicroUsd: 3_000_000,
  heldMicroUsd: 1_000_000,
  leftMicroUsd: 5_000_000,
  lines: [
    {
      key: DeepResearchPriceLineKey.BASE,
      priceMicroUsd: 4_000_000,
      usedMicroUsd: 3_000_000,
      plannedUnits: 4,
      doneUnits: 3,
      chargedInFull: true,
    },
  ],
  final: null,
};
const paused = {
  status: 'PAUSED_BUDGET',
  pause: {
    reason: DeepResearchPauseReason.BUDGET_REACHED,
    deadlineAt: '2027-01-02T10:00:00.000Z',
  },
};

describe('DeepResearchMoneyBlock', () => {
  it('draws nothing when the server sends no money and no deadline', () => {
    const { container } = render(<DeepResearchMoneyBlock job={{ status: 'RUNNING' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the running totals and says that the job itself is charged in full, also on a cancel', () => {
    render(<DeepResearchMoneyBlock job={{ status: 'RUNNING', money }} />);
    const block = screen.getByTestId('deep-research-money');
    expect(block.textContent).toContain('$5.00');
    expect(block.textContent).toContain('Search and report');
    expect(block.textContent).toContain(
      'full price of the job itself is charged, also if you cancel',
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says the same of an option past the line, and names it as an option', () => {
    const [line] = money.lines;
    const option = { ...line!, key: DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO };
    render(
      <DeepResearchMoneyBlock job={{ status: 'RUNNING', money: { ...money, lines: [option] } }} />,
    );
    const text = screen.getByTestId('deep-research-money').textContent ?? '';
    expect(text).toContain('full price of this option is charged, also if you cancel');
  });

  it('shows charged and returned instead of the running totals when settled', () => {
    const final = { chargedMicroUsd: 3_000_000, returnedMicroUsd: 6_000_000 };
    render(<DeepResearchMoneyBlock job={{ status: 'CANCELLED', money: { ...money, final } }} />);
    const text = screen.getByTestId('deep-research-money').textContent ?? '';
    expect(text).toContain('Returned to your credit');
    expect(text).toContain('$6.00');
    expect(text).not.toContain('Set aside');
  });

  it('asks for an answer only for a job waiting at its limit', () => {
    render(<DeepResearchMoneyBlock job={paused} />);
    expect(screen.getByRole('alert').textContent).toContain('Jan 2');
  });

  it('asks nothing of a job the owner paused', () => {
    const job = { ...paused, pause: { ...paused.pause, reason: DeepResearchPauseReason.OWNER } };
    const { container } = render(<DeepResearchMoneyBlock job={job} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows no money when an amount is unreadable, and skips a line it cannot name', () => {
    expect(deepMoneyViewOf({ ...money, usedMicroUsd: Number.NaN })).toBeNull();
    const [line] = money.lines;
    const unknown = { ...money, lines: [{ ...line!, key: 'NEW' as DeepResearchPriceLineKey }] };
    expect(deepMoneyLinesOf(unknown)).toEqual([]);
  });
});
