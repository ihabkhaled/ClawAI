// Owner decisions 2026-11-30: users see the real wallet charge, never the reserved maximum; ClawAI
// pays a Free video; and the app says clips work best on narrated video.

import { HighlightJobStatus } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightEstimateCard } from '@/components/highlights/highlight-estimate-card';
import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import { HighlightNarratedNote } from '@/components/highlights/highlight-narrated-note';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import {
  englishT,
  highlightConfig,
  highlightEstimate,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';

// A row's relative time needs the app's locale provider; it is not what is tested here.
vi.mock('@/components/shared/relative-time', () => ({ RelativeTime: () => null }));

const NARRATED =
  'Clips work best on narrated video. In unscripted talk, such as interviews, podcasts or live shows, a clip can start or end in the middle of a sentence.';
const COVERED =
  'ClawAI pays for this video, including the AI judges. Nothing is taken from your wallet.';

function row(overrides: Parameters<typeof highlightJob>[0]): void {
  render(
    <ul>
      <HighlightJobRow
        job={highlightJob({ status: HighlightJobStatus.COMPLETED, ...overrides })}
        t={englishT}
        locale="en"
        canRetry={false}
        onDelete={vi.fn()}
      />
    </ul>,
  );
}

function estimateCard(estimate: ReturnType<typeof highlightEstimate>): void {
  const wizard = {
    t: englishT,
    locale: 'en',
    config: { config: highlightConfig() },
    estimate: { estimate, isLoading: false, error: null, refresh: vi.fn() },
    start: {
      approvedText: '50',
      setApprovedText: vi.fn(),
      approvedMaxMicroUsd: 50_000_000,
      canStart: true,
      isStarting: false,
      error: null,
      start: vi.fn(),
    },
  } as unknown as HighlightWizardStepProps['wizard'];
  render(<HighlightEstimateCard wizard={wizard} />);
}

describe('the history list shows what left the wallet', () => {
  it('shows the debit, not the amount counted against the approval', () => {
    row({ walletChargeMicroUsd: 74_000, chargedMicroUsd: 112_000 });

    expect(screen.getByText('$0.0740 from your wallet')).toBeInTheDocument();
    expect(screen.queryByText(/0\.112/u)).not.toBeInTheDocument();
  });

  it.each([
    [
      { walletChargeMicroUsd: 0, modelsPaidByClawAi: true, approvedMaxMicroUsd: 0 },
      'Covered by ClawAI',
    ],
    // Something was approved, so something may still be charged: never called covered.
    [{ walletChargeMicroUsd: 0, modelsPaidByClawAi: true }, 'Nothing from your wallet'],
    [{ walletChargeMicroUsd: 0, modelsPaidByClawAi: false }, 'Nothing from your wallet'],
    [{ walletChargeMicroUsd: null }, 'Wallet charge unavailable'],
  ])('says what is true for %o', (overrides, text) => {
    row({ chargedMicroUsd: 112_000, ...overrides });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/0\.112/u)).not.toBeInTheDocument();
  });
});

describe('the price screen', () => {
  it('tells a Free user that ClawAI pays, and asks them to approve nothing', () => {
    estimateCard(highlightEstimate({ lowMicroUsd: 0, highMicroUsd: 0, modelsPaidByClawAi: true }));

    expect(screen.getByText(COVERED)).toBeInTheDocument();
    expect(screen.queryByLabelText('Maximum you approve (USD)')).not.toBeInTheDocument();
    expect(screen.queryByTestId('highlight-estimate-range')).not.toBeInTheDocument();
    expect(screen.queryByText('You pay only for the work that is done.')).not.toBeInTheDocument();
    expect(screen.getByText(NARRATED)).toBeInTheDocument();
  });

  it('still shows the price and the approval when something is billed', () => {
    estimateCard(highlightEstimate({ modelsPaidByClawAi: true }));

    expect(screen.getByTestId('highlight-estimate-range')).toBeInTheDocument();
    expect(screen.getByLabelText('Maximum you approve (USD)')).toBeInTheDocument();
    expect(
      screen.getByText('ClawAI pays for the AI judges. This price is for processing the video.'),
    ).toBeInTheDocument();
  });

  it('labels every estimate: clips work best on narrated video', () => {
    estimateCard(highlightEstimate());

    expect(screen.getByText(NARRATED)).toBeInTheDocument();
    expect(screen.queryByText(COVERED)).not.toBeInTheDocument();
  });

  it('has the same label as its own note for the new-job screen', () => {
    render(<HighlightNarratedNote t={englishT} />);

    expect(screen.getByRole('note')).toHaveTextContent(NARRATED);
  });
});
