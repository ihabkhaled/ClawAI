import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchProgressCard } from '@/components/research/deep/chat/deep-research-progress-card';
import { DeepResearchReportCard } from '@/components/research/deep/chat/deep-research-report-card';
import {
  DeepResearchChatStatus,
  DeepResearchReadRoute,
  DeepResearchSourceOwnership,
  DeepResearchStage,
} from '@/enums/deep-research-chat.enum';
import type { DeepResearchChatJob } from '@/types/deep-research-chat.types';

vi.mock('@/lib/i18n', async () => (await import('./deep-chat-i18n.mock')).deepChatI18nModule());
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const job: DeepResearchChatJob = {
  id: 'job-1',
  status: DeepResearchChatStatus.RUNNING,
  stage: DeepResearchStage.READING,
  queuePosition: null,
  queriesUsed: 12,
  pagesRead: 40,
  sourcesFound: 90,
  createdAt: '2026-12-17T10:00:00.000Z',
  finishedAt: null,
  threadId: 'thread-1',
};

const progress = (over: Partial<DeepResearchChatJob>, extra = {}): React.ReactElement => (
  <DeepResearchProgressCard
    job={{ ...job, ...over }}
    isLoading={false}
    isError={false}
    onCancel={vi.fn()}
    cancelOpen={false}
    cancelBody="The job stops now."
    onCancelOpenChange={vi.fn()}
    isCancelling={false}
    onStop={vi.fn()}
    isStopping={false}
    {...extra}
  />
);

describe('Deep research progress card', () => {
  it('shows the stage, the counters, the promise to notify and the page link', () => {
    render(progress({}));
    expect(screen.getByText('Reading pages')).toBeTruthy();
    expect(screen.getByText('12 searches, 40 pages read, 90 sources')).toBeTruthy();
    expect(screen.getByText(/You can leave this page/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Deep research' }).getAttribute('href')).toBe(
      '/deep-research/job-1',
    );
  });

  it('shows the place in line while the job waits', () => {
    render(progress({ status: DeepResearchChatStatus.QUEUED, stage: null, queuePosition: 3 }));
    expect(screen.getByText('Waiting in line: place 3')).toBeTruthy();
  });

  it('says why a paused job waits, with no new control', () => {
    render(
      progress({
        status: DeepResearchChatStatus.PAUSED_BUDGET,
        pause: { reason: 'BUDGET_REACHED', deadlineAt: '2026-12-18T10:00:00.000Z' },
      }),
    );
    expect(screen.getByTestId('deep-research-state').textContent).toBe('Needs your decision');
    expect(screen.getByTestId('deep-research-pause').textContent).toBe(
      'The spending limit was reached.',
    );
    expect(screen.queryByTestId('deep-research-narration')).toBeNull();
    expect(screen.queryByText(/You can leave this page/)).toBeNull();
    expect(screen.getByText(/pages read/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop writing' })).toBeNull();
  });

  it('shows "Working" for a status it does not know, with no reason line', () => {
    render(progress({ status: 'REVIEWING' as DeepResearchChatStatus }));
    expect(screen.getByTestId('deep-research-state').textContent).toBe('Working');
    expect(screen.queryByTestId('deep-research-pause')).toBeNull();
    expect(screen.getByText(/You can leave this page/)).toBeTruthy();
  });

  it('asks before cancelling, and offers cancel only before the report is written', () => {
    const onOpen = vi.fn();
    const { rerender } = render(progress({}, { onCancelOpenChange: onOpen }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpen).toHaveBeenCalledWith(true);
    rerender(progress({ status: DeepResearchChatStatus.WRITING }));
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('offers Stop writing only while the report is being written', () => {
    const onStop = vi.fn();
    const { rerender } = render(progress({ status: DeepResearchChatStatus.WRITING }, { onStop }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop writing' }));
    expect(onStop).toHaveBeenCalledTimes(1);
    rerender(progress({}));
    expect(screen.queryByRole('button', { name: 'Stop writing' })).toBeNull();
  });

  it('says so when a job was cancelled or failed, with no counters or Cancel', () => {
    const { rerender } = render(progress({ status: DeepResearchChatStatus.CANCELLED }));
    expect(screen.getByText('This job was cancelled.')).toBeTruthy();
    rerender(progress({ status: DeepResearchChatStatus.FAILED }));
    expect(screen.getByText('This job could not be finished.')).toBeTruthy();
    expect(screen.queryByText(/pages read/)).toBeNull();
  });

  it('has a loading and an error state', () => {
    const { rerender } = render(progress({}, { job: null, isLoading: true }));
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(progress({}, { job: null, isError: true }));
    expect(screen.getByRole('alert').textContent).toBe('Could not load progress.');
  });
});

describe('Deep research report card', () => {
  const done: DeepResearchChatJob = {
    ...job,
    status: DeepResearchChatStatus.COMPLETED_PARTIAL,
    finishedAt: '2026-12-17T10:20:00.000Z',
    coverage: {
      searches: 30,
      linksSeen: 400,
      pagesRead: 120,
      pagesNotOpened: 9,
      languages: ['en', 'fr'],
    },
    sources: [
      {
        index: 1,
        url: 'https://example.org/a',
        host: 'example.org',
        title: 'A report',
        sourceType: 'NEWS',
        language: 'en',
        ownershipLabel: DeepResearchSourceOwnership.INDEPENDENT,
        readRoute: DeepResearchReadRoute.ARCHIVE,
      },
      {
        index: 2,
        url: 'https://example.net/b',
        host: 'example.net',
        title: null,
        sourceType: 'BLOG',
        language: null,
        ownershipLabel: DeepResearchSourceOwnership.UNKNOWN,
        readRoute: DeepResearchReadRoute.LIVE,
      },
    ],
  };

  it('shows the partial notice, the coverage line and labelled sources', () => {
    render(<DeepResearchReportCard job={done} onSummarize={vi.fn()} isSummarizing={false} />);
    expect(screen.getByRole('note').textContent).toMatch(/shorter than planned/);
    expect(screen.getByTestId('deep-research-coverage').textContent).toContain(
      'read 120 pages (9 could not be opened)',
    );
    expect(screen.getByText('Independent')).toBeTruthy();
    expect(screen.getByText('From an archive copy')).toBeTruthy();
    // An unknown owner is never shown as a claim; a live read needs no note.
    expect(screen.queryByText('Not labelled')).toBeNull();
    expect(screen.queryByText('Read live')).toBeNull();
    expect(screen.getByRole('link', { name: /\[2\] example.net/ }).getAttribute('rel')).toContain(
      'noopener',
    );
  });

  it('summarizes on request', () => {
    const onSummarize = vi.fn();
    render(<DeepResearchReportCard job={done} onSummarize={onSummarize} isSummarizing={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    expect(onSummarize).toHaveBeenCalledTimes(1);
  });

  it('has no partial notice for a full report', () => {
    render(
      <DeepResearchReportCard
        job={{ ...done, status: DeepResearchChatStatus.COMPLETED }}
        onSummarize={vi.fn()}
        isSummarizing={false}
      />,
    );
    expect(screen.queryByRole('note')).toBeNull();
  });
});
