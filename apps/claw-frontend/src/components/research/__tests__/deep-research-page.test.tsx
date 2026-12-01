import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import DeepResearchPage from '@/app/(portal)/deep-research/page';
import { DeepResearchComposerLink } from '@/components/research/deep/deep-research-composer-link';
import { DeepResearchJobStatus, DeepResearchRefusal } from '@/enums/deep-research.enum';
import { deepResearchEn } from '@/lib/i18n/locales/deep-research/en';
import { ApiClientError } from '@/services/shared/api-client';
import type { DeepResearchEligibility, DeepResearchJob } from '@/types/deep-research.types';
import { startRequestOf } from '@/utilities/deep-research.utility';

const repository = vi.hoisted(() => ({
  eligibility: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  start: vi.fn(),
  cancel: vi.fn(),
  attachToChat: vi.fn(),
}));
const createThread = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const canOpen = vi.hoisted(() => vi.fn(() => true));

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/repositories/chat/chat.repository', () => ({ chatRepository: { createThread } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/auth/use-can-open-route', () => ({ useCanOpenRoute: () => canOpen }));
// The real English dictionary: a missing key would show up as a raw key on screen.
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, unknown>) => {
      const value = key
        .split('.')
        .slice(1)
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          deepResearchEn,
        );
      const text = key.startsWith('deepResearch.') && typeof value === 'string' ? value : key;
      return Object.entries(params ?? {}).reduce(
        (out, [name, param]) => out.replace(`{${name}}`, String(param)),
        text,
      );
    },
  }),
}));

const eligible: DeepResearchEligibility = {
  available: true,
  reason: null,
  caps: { maxQueries: 120, maxPages: 40, maxMinutes: 30, maxCostMicroUsd: null },
  monthlyJobs: 3,
  jobsUsedThisMonth: 1,
  estimatedMaxCostMicroUsd: 0,
  pricesSet: false,
};

const job: DeepResearchJob = {
  id: 'job-1',
  status: DeepResearchJobStatus.RUNNING,
  stopReason: null,
  topic: 'solar panel recycling',
  questions: [],
  threadId: null,
  runId: 'run-1',
  cancelRequested: false,
  caps: eligible.caps ?? { maxQueries: 1, maxPages: 1, maxMinutes: 1, maxCostMicroUsd: null },
  queriesUsed: 12,
  pagesUsed: 6,
  pagesRead: 4,
  sourcesFound: 33,
  failedQueries: 0,
  searchCalls: 12,
  pageFetches: 6,
  costMicroUsd: 0,
  activeSeconds: 30,
  waitingUntil: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  startedAt: '2026-12-01T10:00:01.000Z',
  finishedAt: null,
};

const wrap = (children: ReactNode): React.ReactElement => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('deep research page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canOpen.mockReturnValue(true);
    repository.eligibility.mockResolvedValue(eligible);
    repository.list.mockResolvedValue([]);
  });

  it('says what the job may do and who pays, and starts only with the usage accepted', async () => {
    repository.start.mockResolvedValue(job);
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText(deepResearchEn.cost.who)).toBeTruthy();
    expect(screen.getByText(deepResearchEn.cost.noPrices)).toBeTruthy();
    const submit = screen.getByTestId('deep-start-submit') as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(deepResearchEn.form.topic), {
      target: { value: 'solar panel recycling' },
    });
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(submit);
    await waitFor(() =>
      expect(repository.start).toHaveBeenCalledWith({
        topic: 'solar panel recycling',
        acknowledgeUsage: true,
      }),
    );
  });

  it('shows why a job cannot start, with no form', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      available: false,
      reason: DeepResearchRefusal.SWITCHED_OFF,
      caps: null,
    });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText(deepResearchEn.refusal.switchedOff)).toBeTruthy();
    expect(screen.queryByTestId('deep-start-submit')).toBeNull();
  });

  it('translates a refusal from the server by its code', async () => {
    repository.start.mockRejectedValue(
      new ApiClientError({
        message: 'research.deep.refused',
        status: 429,
        code: 'DEEP_RESEARCH_ALREADY_RUNNING',
      }),
    );
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-start-submit');
    fireEvent.change(screen.getByLabelText(deepResearchEn.form.topic), {
      target: { value: 'solar panel recycling' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByTestId('deep-start-submit'));
    expect(await screen.findByText(deepResearchEn.refusal.alreadyRunning)).toBeTruthy();
  });

  it('shows real counters and cancels a running job', async () => {
    repository.list.mockResolvedValue([job]);
    repository.get.mockResolvedValue({ ...job, bundle: null });
    repository.cancel.mockResolvedValue({ ...job, bundle: null });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText('Searches: 12 of 120')).toBeTruthy();
    expect(screen.getByText('Pages read: 4 (limit 40)')).toBeTruthy();
    fireEvent.click(screen.getByTestId('deep-job-job-1-cancel'));
    await waitFor(() => expect(repository.cancel).toHaveBeenCalledWith('job-1'));
  });

  it('offers a result only for a job that ended with sources', async () => {
    repository.list.mockResolvedValue([
      job,
      { ...job, id: 'empty', status: DeepResearchJobStatus.CANCELLED, sourcesFound: 0 },
      { ...job, id: 'done', status: DeepResearchJobStatus.COMPLETED },
    ]);
    repository.get.mockResolvedValue({ ...job, bundle: null });
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-job-done');
    expect(screen.getAllByText(deepResearchEn.actions.view)).toHaveLength(1);
  });

  it('asks again whether a job may start while one is still running', async () => {
    repository.eligibility
      .mockResolvedValueOnce({
        ...eligible,
        available: false,
        reason: DeepResearchRefusal.ALREADY_RUNNING,
      })
      .mockResolvedValue(eligible);
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText(deepResearchEn.refusal.alreadyRunning)).toBeTruthy();
    expect(await screen.findByTestId('deep-start-submit', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText(deepResearchEn.refusal.alreadyRunning)).toBeNull();
  }, 15_000);

  it('opens a new chat with the finished sources attached', async () => {
    const done = { ...job, status: DeepResearchJobStatus.COMPLETED };
    repository.list.mockResolvedValue([done]);
    repository.get.mockResolvedValue({
      ...done,
      bundle: {
        intent: job.topic,
        workflow: 'SEARCH_THEN_FETCH',
        mode: 'detailed',
        requestedModel: null,
        toolsUsed: [],
        items: [],
        warnings: [],
        providerSelection: { providerName: null },
      },
    });
    createThread.mockResolvedValue({ id: 'thread-7' });
    repository.attachToChat.mockResolvedValue(done);
    render(wrap(<DeepResearchPage />));
    fireEvent.click(await screen.findByTestId('deep-use-in-chat'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/chat/thread-7'));
    expect(repository.attachToChat).toHaveBeenCalledWith('job-1', 'thread-7');
  });
});

describe('the composer link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canOpen.mockReturnValue(true);
  });

  it.each([
    [DeepResearchRefusal.SWITCHED_OFF, false],
    [DeepResearchRefusal.NOT_ON_PLAN, false],
    [DeepResearchRefusal.MONTHLY_JOBS_USED, true],
    [null, true],
  ])('for reason %s is shown: %s', async (reason, shown) => {
    repository.eligibility.mockResolvedValue({ ...eligible, reason });
    render(wrap(<DeepResearchComposerLink />));
    await waitFor(() => expect(repository.eligibility).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByTestId('composer-deep-research-link') !== null).toBe(shown),
    );
  });

  it('is not drawn when the route is closed to the account', async () => {
    canOpen.mockReturnValue(false);
    repository.eligibility.mockResolvedValue(eligible);
    render(wrap(<DeepResearchComposerLink />));
    await waitFor(() => expect(repository.eligibility).toHaveBeenCalled());
    expect(screen.queryByTestId('composer-deep-research-link')).toBeNull();
  });
});

describe('the start request', () => {
  const draft = { topic: 'solar panels', questions: 'cost?\nx\n', maxQueries: '', consent: true };

  it('drops short question lines and refuses a number outside the caps', () => {
    expect(startRequestOf(draft, 100)?.questions).toEqual(['cost?']);
    expect(startRequestOf({ ...draft, maxQueries: '500' }, 100)).toBeNull();
    expect(startRequestOf({ ...draft, maxQueries: '2' }, 100)).toBeNull();
    expect(startRequestOf({ ...draft, consent: false }, 100)).toBeNull();
  });
});
