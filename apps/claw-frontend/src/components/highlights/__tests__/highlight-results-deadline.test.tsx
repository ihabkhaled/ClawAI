// ADR-249 (owner, 2026-12-01): results can be downloaded for 2 hours, then they are deleted and
// must be generated and paid for again. The user is told before paying, sees the time left and the
// exact local deadline, and gets an explanation once it has passed.

import { HighlightClipStatus, HighlightJobStatus, UserNotificationKind } from '@claw/shared-types';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightAccessNotice } from '@/components/highlights/highlight-access-notice';
import { HighlightEstimateCard } from '@/components/highlights/highlight-estimate-card';
import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import { HighlightResultsPanel } from '@/components/highlights/highlight-results-panel';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import {
  englishT,
  highlightClip,
  highlightConfig,
  highlightEstimate,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';
import {
  formatHighlightDeadline,
  formatHighlightTimeLeft,
} from '@/utilities/highlight-deadline.utility';
import { buildNotificationRowText } from '@/utilities/notification-text.utility';

vi.mock('@/components/shared/relative-time', () => ({ RelativeTime: () => null }));

const NOW = new Date('2026-12-01T10:00:00.000Z');
const DEADLINE = '2026-12-01T12:00:00.000Z';
const LOCAL = formatHighlightDeadline(DEADLINE, 'en');

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

const finished = (overrides: Parameters<typeof highlightJob>[0] = {}) =>
  highlightJob({
    status: HighlightJobStatus.COMPLETED,
    finishedAt: NOW.toISOString(),
    clipsExpireAt: DEADLINE,
    resultsExpired: false,
    ...overrides,
  });

function panel(job: ReturnType<typeof highlightJob>, onDeadline = vi.fn()) {
  const view = render(
    <HighlightResultsPanel
      job={job}
      clips={[highlightClip()]}
      t={englishT}
      locale="en"
      onDeadline={onDeadline}
    />,
  );
  return { ...view, onDeadline };
}

describe('the price and start step', () => {
  function estimateCard(hours: number): void {
    const wizard = {
      t: englishT,
      locale: 'en',
      config: { config: highlightConfig() },
      estimate: {
        estimate: highlightEstimate({ resultRetentionHours: hours }),
        isLoading: false,
        error: null,
        refresh: vi.fn(),
      },
      form: { publish: { autoUpload: false } },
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

  it('says before paying how long the results last and that getting them back costs again', () => {
    estimateCard(2);

    const notice = screen.getByTestId('highlight-retention-notice');
    expect(notice).toHaveTextContent('Download within 2 hours');
    expect(notice).toHaveTextContent('permanently deleted');
    expect(notice).toHaveTextContent('pay again');
    // It stands above the button that spends.
    const start = screen.getByRole('button', { name: 'Start' });
    expect(notice.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says nothing rather than a raw placeholder when an older server sends no hours', () => {
    estimateCard(undefined as never);
    expect(screen.queryByTestId('highlight-retention-notice')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('{count}');
  });

  it('uses the hours the server will give, in the right plural', () => {
    estimateCard(1);
    expect(screen.getByTestId('highlight-retention-notice')).toHaveTextContent(
      'Download within 1 hour ',
    );
  });
});

describe('the job and results screen', () => {
  it('tells a running job what will happen once it finishes', () => {
    panel(highlightJob({ resultRetentionHours: 2 }));

    expect(screen.getByTestId('highlight-retention-notice')).toHaveTextContent(
      'Download within 2 hours',
    );
  });

  it('shows the time left and the exact local deadline, and counts down', () => {
    panel(finished());

    const banner = screen.getByTestId('highlight-results-deadline');
    expect(banner).toHaveTextContent(LOCAL);
    expect(banner).toHaveTextContent('2 hr left');

    act(() => {
      vi.advanceTimersByTime(31 * 60_000);
    });

    expect(banner).toHaveTextContent('1 hr 29 min left');
  });

  it('asks the server again at the deadline, and does not claim deletion on its own clock', () => {
    const { onDeadline } = panel(finished());

    act(() => {
      vi.advanceTimersByTime(2 * 3_600_000 - 1000);
    });
    expect(onDeadline).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(onDeadline).toHaveBeenCalled();
    expect(screen.queryByTestId('highlight-results-expired')).not.toBeInTheDocument();
    expect(screen.getByTestId('highlight-results-deadline')).toHaveTextContent(
      'less than a minute',
    );
  });

  it('explains an expired job and offers a new one', () => {
    panel(finished({ resultsExpired: true }));

    const expired = screen.getByTestId('highlight-results-expired');
    expect(expired).toHaveTextContent('These results were deleted');
    expect(expired).toHaveTextContent(LOCAL);
    expect(expired).toHaveTextContent('pay again');
    expect(screen.getByRole('link', { name: 'New highlight job' })).toHaveAttribute(
      'href',
      '/highlights/new',
    );
    expect(screen.queryByTestId('highlight-results-deadline')).not.toBeInTheDocument();
  });

  it('says nothing about downloads for an ended job that made nothing', () => {
    const view = render(
      <HighlightResultsPanel
        job={finished({ status: HighlightJobStatus.FAILED })}
        clips={[]}
        t={englishT}
        locale="en"
        onDeadline={vi.fn()}
      />,
    );
    expect(view.container).toBeEmptyDOMElement();
  });

  it('asks nobody to download a failed job whose clips never rendered (it was refunded)', () => {
    const view = render(
      <HighlightResultsPanel
        job={finished({ status: HighlightJobStatus.FAILED })}
        clips={[highlightClip({ status: HighlightClipStatus.FAILED, renditions: [] })]}
        t={englishT}
        locale="en"
        onDeadline={vi.fn()}
      />,
    );
    expect(view.container).toBeEmptyDOMElement();
  });
});

describe('the history list', () => {
  const row = (job: ReturnType<typeof highlightJob>): void => {
    render(
      <ul>
        <HighlightJobRow job={job} t={englishT} locale="en" canRetry={false} onDelete={vi.fn()} />
      </ul>,
    );
  };

  it('shows the deadline and the time left', () => {
    row(finished({ clipCountReady: 3 }));
    expect(screen.getByText(`Download before ${LOCAL} (2 hr left)`)).toBeInTheDocument();
  });

  it('says the results are deleted, without a "0 of 5 clips ready" line', () => {
    row(finished({ resultsExpired: true, clipCountReady: 0 }));
    expect(screen.getByText('Results deleted')).toBeInTheDocument();
    expect(screen.queryByText(/clips ready/u)).not.toBeInTheDocument();
  });
});

describe('the notice when new work is off', () => {
  const access = {
    canCreate: false,
    isUnknown: false,
    isLocked: false,
    isHidden: true,
    reason: null,
    feature: 'HIGHLIGHTS',
  };
  const draw = (hasContent: boolean) =>
    render(
      <HighlightAccessNotice
        access={access as never}
        config={null}
        hasContent={hasContent}
        t={englishT}
      />,
    );

  it('does not let "what you made stays here" read as for ever', () => {
    draw(true);
    expect(screen.getByText(/only until their download time ends/u)).toBeInTheDocument();
  });

  it('says nothing about results to a user who made none', () => {
    draw(false);
    expect(screen.queryByText(/download time ends/u)).not.toBeInTheDocument();
  });
});

describe('time left', () => {
  it.each([
    [2 * 3_600_000, '2 hr'],
    [3_600_000 + 20 * 60_000, '1 hr 20 min'],
    // Rounded down: never more time than there is.
    [20 * 60_000 + 59_000, '20 min'],
    [59_000, 'soon'],
    [-5, 'soon'],
    [6 * 86_400_000 + 3 * 3_600_000 + 60_000, '6 days 3 hr'],
  ])('writes %i ms as %s', (ms, text) => {
    expect(formatHighlightTimeLeft(ms, 'en', 'soon')).toBe(text);
  });

  it('writes the deadline with the time zone it is in', () => {
    expect(LOCAL).toMatch(/2026.*\d{2}:\d{2}.*(UTC|GMT|[A-Z]{3,5})/u);
    expect(formatHighlightDeadline('nonsense', 'en')).toBe('');
  });
});

describe('the "ready" notification', () => {
  const item = (params: Record<string, string>) => ({
    id: 'n1',
    kind: UserNotificationKind.HIGHLIGHTS_READY,
    link: '/highlights/job-1',
    params,
    readAt: null,
    createdAt: NOW.toISOString(),
  });

  it('states the deadline in the reader’s own time', () => {
    const text = buildNotificationRowText(
      item({ readyCount: '3', availableUntil: DEADLINE }),
      englishT,
      'en',
      NOW.getTime(),
    );
    expect(text.body).toContain(LOCAL);
    expect(text.body).toContain('deleted');
    expect(text.body).not.toContain('{');
  });

  it('keeps the plain words for a notice sent without a deadline', () => {
    const text = buildNotificationRowText(item({ readyCount: '3' }), englishT, 'en', NOW.getTime());
    expect(text.body).toBe('Open Highlight Studio to preview and download them.');
  });
});
