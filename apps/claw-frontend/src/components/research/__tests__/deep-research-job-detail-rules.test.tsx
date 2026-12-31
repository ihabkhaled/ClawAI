import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchJobDetail } from '@/components/research/deep/deep-research-job-detail';
import { DeepResearchJobStatus } from '@/enums/deep-research.enum';
import type { DeepResearchJobDetailProps } from '@/types/deep-research-jobs.types';

vi.mock('@/components/billing/portal-deep-research-price-rules', () => ({
  PortalDeepResearchPriceRules: () => <aside data-testid="deep-research-price-rules" />,
}));
// The share button asks the server; it has its own spec.
vi.mock('@/components/research/deep/deep-research-share-dialog', () => ({
  DeepResearchShareDialog: () => null,
}));
vi.mock('@/components/research/deep/deep-research-money-block', () => ({
  DeepResearchMoneyBlock: () => null,
}));
vi.mock('@/components/research/deep/deep-research-result-card', () => ({
  DeepResearchResultCard: () => null,
}));
const report = vi.hoisted(() => ({ view: vi.fn() }));
vi.mock('@/repositories/research/deep-research-report.repository', () => ({
  deepResearchReportRepository: report,
}));
vi.mock('@/hooks/research/use-deep-research-share-offered', () => ({
  useDeepResearchShareOffered: () => ({ isLive: false }),
}));
vi.mock('@/components/research/deep/deep-research-cancel-dialog', () => ({
  DeepResearchCancelDialog: () => <div role="dialog" />,
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const detail = (status: DeepResearchJobStatus): DeepResearchJobDetailProps => ({
  t: (key: string) => key,
  locale: 'en',
  job: {
    id: 'job-1',
    title: 'Topic',
    status,
    queriesUsed: 0,
    pagesRead: 0,
    sourcesFound: 0,
    stopReason: null,
    threadId: null,
    cancelRequested: false,
    caps: { maxQueries: 100, maxPages: 100, maxMinutes: 30 },
    pagesUsed: 0,
    hasReport: false,
    reportMarkdown: null,
    report: null,
    sources: [],
    startedAt: null,
    finishedAt: null,
    createdAt: '2026-12-30T00:00:00.000Z',
  } as unknown as DeepResearchJobDetailProps['job'],
  isAttaching: false,
  isCancelOpen: false,
  onUseInChat: vi.fn(),
  onAskCancel: vi.fn(),
  onDismissCancel: vi.fn(),
});

describe('the cancel rule beside the job page Cancel button', () => {
  it('is shown while the job can be cancelled', () => {
    render(<DeepResearchJobDetail {...detail(DeepResearchJobStatus.RUNNING)} />);

    expect(screen.getByTestId('deep-detail-cancel')).toBeInTheDocument();
    expect(screen.getByTestId('deep-research-price-rules')).toBeInTheDocument();
  });

  it('is left out once the job has ended', () => {
    render(<DeepResearchJobDetail {...detail(DeepResearchJobStatus.COMPLETED)} />);

    expect(screen.queryByTestId('deep-research-price-rules')).toBeNull();
  });
});

describe('what the job page says about a job', () => {
  const show = (
    job: Partial<DeepResearchJobDetailProps['job']>,
    props: Partial<DeepResearchJobDetailProps> = {},
    status = DeepResearchJobStatus.RUNNING,
  ): DeepResearchJobDetailProps => {
    const base = detail(status);
    const all = { ...base, ...props, job: { ...base.job, ...job } };
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <DeepResearchJobDetail {...all} />
      </QueryClientProvider>,
    );
    return all;
  };

  it('asks before a cancel, and shows the question while it is open', () => {
    const { onAskCancel } = show({});
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('deep-detail-cancel'));
    expect(onAskCancel).toHaveBeenCalledTimes(1);
    show({}, { isCancelOpen: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('says it is stopping from the moment it was asked to', () => {
    show({ cancelRequested: true });
    expect(screen.getByTestId('deep-detail-status')).toHaveTextContent(
      'deepResearch.actions.cancelling',
    );
  });

  it('says cancelled, not stopping, once it has ended', () => {
    show({ cancelRequested: true }, {}, DeepResearchJobStatus.CANCELLED);
    expect(screen.getByTestId('deep-detail-status')).not.toHaveTextContent('cancelling');
  });

  it('explains pages read past the page limit: they came with the search results', () => {
    show({ pagesUsed: 95, pagesAttempted: 137, pagesBlocked: 4, pagesRead: 139 });
    expect(screen.getByTestId('deep-detail-search-texts')).toBeInTheDocument();
  });

  it('says nothing of the kind when every page was opened, or the server does not tell', () => {
    show({ pagesUsed: 10, pagesAttempted: 8, pagesBlocked: 2 });
    show({ pagesUsed: 10 });
    expect(screen.queryByTestId('deep-detail-search-texts')).toBeNull();
  });

  it('only shows a source list: no edit, and no request the server refuses with 409', async () => {
    show(
      { reportMarkdown: '## Sources', hasReport: false },
      {},
      DeepResearchJobStatus.COMPLETED_PARTIAL,
    );
    expect(await screen.findByText('Sources')).toBeInTheDocument();
    expect(screen.queryByTestId('deep-report-edit')).toBeNull();
    expect(report.view).not.toHaveBeenCalled();
  });

  it('reads the versions of a written report and lets its owner edit it', async () => {
    report.view.mockResolvedValue({
      revision: 0,
      markdown: '## Findings',
      versions: [],
      translationEnabled: false,
    });
    show({ reportMarkdown: '## Findings', hasReport: true }, {}, DeepResearchJobStatus.COMPLETED);
    await waitFor(() => expect(report.view).toHaveBeenCalledWith('job-1'));
    expect(screen.getByTestId('deep-report-edit')).toBeInTheDocument();
  });
});
