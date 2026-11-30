import { HighlightJobStatus, HighlightPauseReason } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightProgress } from '@/components/highlights/highlight-progress';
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

  // A used-up plan allowance pauses with the same reason as an empty wallet: adding credit does
  // not help then, so the text must not promise that it does.
  it('names the plan allowance beside credit as a reason for a CREDITS pause', () => {
    mount(
      highlightJob({
        status: HighlightJobStatus.PAUSED_CREDITS,
        pauseReason: HighlightPauseReason.CREDITS,
      }),
    );

    expect(screen.getByText(/credit.*or your plan’s AI allowance/i)).toBeInTheDocument();
    expect(screen.getByText(/resets/i)).toBeInTheDocument();
  });

  // A picked model whose real cost the billing service does not disclose counts at its reserved
  // maximum: the wallet is debited that much or less, never more.
  it('shows the job figure as an upper bound, not as the exact debit', () => {
    mount(
      highlightJob({
        status: HighlightJobStatus.COMPLETED,
        chargedMicroUsd: 308_572,
        approvedMaxMicroUsd: 500_000,
      }),
    );

    expect(screen.getByText(/^Up to \$0\.31 spent of \$0\.50 approved$/)).toBeInTheDocument();
  });
});
