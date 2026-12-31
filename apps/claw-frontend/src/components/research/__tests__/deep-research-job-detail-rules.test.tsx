import { render, screen } from '@testing-library/react';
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
    reportMarkdown: null,
    report: null,
    sources: [],
    startedAt: null,
    finishedAt: null,
    createdAt: '2026-12-30T00:00:00.000Z',
  } as unknown as DeepResearchJobDetailProps['job'],
  isAttaching: false,
  isCancelling: false,
  onUseInChat: vi.fn(),
  onCancel: vi.fn(),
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
