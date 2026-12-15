import {
  HighlightErrorCode,
  HighlightFailureSide,
  HighlightJobStatus,
  HighlightPauseReason,
  HighlightStage,
  ProductFeature,
} from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightProgress } from '@/components/highlights/highlight-progress';
import { allowedFeatureAccess } from '@/test/fixtures/feature-access.fixture';
import type { HighlightProgressProps } from '@/types/highlight-component.types';
import {
  englishT,
  highlightConfig,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';

const CAN_LEAVE = 'You can leave this page. The work continues and you get a notification.';

function mount(job: HighlightProgressProps['job']): void {
  const page = {
    t: englishT,
    locale: 'en',
    access: allowedFeatureAccess(ProductFeature.HIGHLIGHTS),
    config: { config: highlightConfig() },
    data: { activity: [], isReconnecting: false, isLost: false, refresh: vi.fn() },
    actions: {
      confirmingCancel: false,
      askCancel: vi.fn(),
      dismissCancel: vi.fn(),
      confirmCancel: vi.fn(),
      isCancelling: false,
      resumeText: '50.00',
      setResumeText: vi.fn(),
      canResume: true,
      resume: vi.fn(),
      isResuming: false,
    },
    deletion: {
      pendingId: null,
      ask: vi.fn(),
      dismiss: vi.fn(),
      confirm: vi.fn(),
      isDeleting: false,
    },
  } as unknown as HighlightProgressProps['page'];
  render(<HighlightProgress page={page} job={job} />);
}

describe('HighlightProgress, as the first real jobs showed it (2026-11-30)', () => {
  it('says the work continues only while it does', () => {
    mount(highlightJob({ status: HighlightJobStatus.RUNNING }));

    expect(screen.getByText(CAN_LEAVE)).toBeInTheDocument();
  });

  it('never says the work continues on a paused job', () => {
    mount(
      highlightJob({
        status: HighlightJobStatus.PAUSED_CREDITS,
        pauseReason: HighlightPauseReason.CREDITS,
      }),
    );

    expect(screen.queryByText(CAN_LEAVE)).not.toBeInTheDocument();
  });

  // ADR-257: a used-up token allowance has its own reason (TOKENS), so a CREDITS pause is about the
  // wallet only and does not send people to wait for a reset that would not help.
  it('says a CREDITS pause needs credit, and names no allowance', () => {
    mount(
      highlightJob({
        status: HighlightJobStatus.PAUSED_CREDITS,
        pauseReason: HighlightPauseReason.CREDITS,
      }),
    );

    expect(screen.getByText(/needs more credit/i)).toBeInTheDocument();
    expect(screen.queryByText(/allowance|resets/i)).not.toBeInTheDocument();
  });

  // Owner decision 2026-11-30: the real wallet charge. What counts against the approval includes
  // reserved maximums, so it is never shown as spend.
  it("shows the wallet's own figure and the approval, never the counted amount", () => {
    mount(
      highlightJob({
        status: HighlightJobStatus.COMPLETED,
        walletChargeMicroUsd: 257_000,
        chargedMicroUsd: 308_572,
        approvedMaxMicroUsd: 500_000,
      }),
    );

    expect(screen.getByText('Taken from your wallet so far: $0.2570')).toBeInTheDocument();
    expect(screen.getByText('Maximum you approved: $0.50')).toBeInTheDocument();
    expect(screen.queryByText(/0\.30|0\.31/u)).not.toBeInTheDocument();
  });

  it.each([
    [
      { walletChargeMicroUsd: 0, modelsPaidByClawAi: true, approvedMaxMicroUsd: 0 },
      'ClawAI pays for this video. Nothing is taken from your wallet.',
    ],
    [
      { walletChargeMicroUsd: 0, modelsPaidByClawAi: false },
      'Nothing has been taken from your wallet.',
    ],
    [{ walletChargeMicroUsd: null }, 'The wallet charge cannot be read right now.'],
  ])('says what is true for %o', (overrides, text) => {
    mount(highlightJob({ status: HighlightJobStatus.COMPLETED, ...overrides }));

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows no approval line for a job that approved nothing (a Free video)', () => {
    mount(highlightJob({ approvedMaxMicroUsd: 0, modelsPaidByClawAi: true }));

    expect(screen.queryByText(/Maximum you approved/u)).not.toBeInTheDocument();
  });
});

describe('HighlightProgress, a failed job (ADR-305)', () => {
  it('names the reason, each failed stage and whose side it is on, without a provider or model', () => {
    mount(
      highlightJob({
        status: HighlightJobStatus.FAILED,
        failureCode: HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM,
        failureReasons: [
          {
            stage: HighlightStage.JUDGE,
            code: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
            side: HighlightFailureSide.SYSTEM,
            count: 2,
          },
        ],
      }),
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Too few of the AI models');
    expect(alert.textContent).toContain('cut off');
    expect(alert.textContent).toContain('Count: 2');
    expect(alert.textContent).toContain('This is on our side');
  });

  it('says it is the user’s side for a plan, credit, or link reason', () => {
    mount(
      highlightJob({
        status: HighlightJobStatus.FAILED,
        failureCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
        failureReasons: [],
      }),
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('This is from your side');
    expect(alert.textContent).not.toContain('This is on our side');
  });
});
