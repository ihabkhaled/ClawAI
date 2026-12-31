import { DeepResearchDateScope, DeepResearchLanguageScope } from '@claw/shared-types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import DeepResearchPage from '@/app/(portal)/deep-research/page';
import { DeepResearchComposerLink } from '@/components/research/deep/deep-research-composer-link';
import { DEEP_RESEARCH_EMPTY_FORM } from '@/constants/deep-research.constants';
import {
  DeepResearchAvailability,
  DeepResearchJobStatus,
  DeepResearchRefusal,
} from '@/enums/deep-research.enum';
import { deepResearchEn } from '@/lib/i18n/locales/deep-research/en';
import { deepResearchHubEn } from '@/lib/i18n/locales/deep-research-hub/en';
import { deepResearchJobsEn } from '@/lib/i18n/locales/deep-research-jobs/en';
import { ApiClientError } from '@/services/shared/api-client';
import type { DeepResearchEligibility, DeepResearchJob } from '@/types/deep-research.types';
import { startRequestOf } from '@/utilities/deep-research.utility';

const repository = vi.hoisted(() => ({
  eligibility: vi.fn(),
  listPage: vi.fn(),
  remove: vi.fn(),
  get: vi.fn(),
  start: vi.fn(),
  cancel: vi.fn(),
  attachToChat: vi.fn(),
  useInThread: vi.fn(),
}));
const createThread = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const canOpen = vi.hoisted(() => vi.fn(() => true));

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/repositories/chat/chat.repository', () => ({ chatRepository: { createThread } }));
const replace = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => '/deep-research',
  useSearchParams: () => new URLSearchParams(search.value),
  useParams: () => ({ jobId: 'job-1' }),
}));
vi.mock('@/hooks/chat/use-available-models', () => ({
  useAvailableModels: () => ({ groupedModels: [], isLoading: false }),
}));
vi.mock('@/components/chat/model-picker', () => ({
  ModelPicker: (props: { id?: string; ariaLabel?: string }) => (
    <button type="button" id={props.id} data-testid="model-picker">
      {props.ariaLabel}
    </button>
  ),
}));
vi.mock('@/hooks/auth/use-can-open-route', () => ({ useCanOpenRoute: () => canOpen }));
// The real English dictionary: a missing key would show up as a raw key on screen.
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, unknown>) => {
      const dictionaries: Record<string, unknown> = {
        deepResearchJobs: deepResearchJobsEn,
        deepResearchHub: deepResearchHubEn,
      };
      const dictionary = dictionaries[key.split('.')[0] ?? ''] ?? deepResearchEn;
      const value = key
        .split('.')
        .slice(1)
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          dictionary,
        );
      const text =
        (key.startsWith('deepResearch.') ||
          key.startsWith('deepResearchJobs.') ||
          key.startsWith('deepResearchHub.')) &&
        typeof value === 'string'
          ? value
          : key;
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
  caps: { maxQueries: 120, maxPages: 40, maxMinutes: 30 },
  monthlyJobs: 3,
  jobsUsedThisMonth: 1,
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
  caps: eligible.caps ?? { maxQueries: 1, maxPages: 1, maxMinutes: 1 },
  queriesUsed: 12,
  pagesUsed: 6,
  pagesRead: 4,
  sourcesFound: 33,
  failedQueries: 0,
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
  const listed = {
    ...job,
    title: 'Solar panel recycling',
    origin: 'PAGE',
    billing: 'INCLUDED',
    stage: null,
    language: 'en',
    languages: ['en'],
    hasReport: false,
  };
  const page = (data: unknown[], total = data.length, limit = 25, pageNo = 1) => ({
    data,
    meta: { total, page: pageNo, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    search.value = '';
    canOpen.mockReturnValue(true);
    repository.eligibility.mockResolvedValue(eligible);
    repository.listPage.mockResolvedValue(page([]));
  });

  it('says what the job may do and who pays, and starts with no tick box', async () => {
    repository.start.mockResolvedValue(job);
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText(deepResearchEn.cost.who)).toBeTruthy();
    expect(screen.queryByText(/platform cost/iu)).toBeNull();
    const submit = screen.getByTestId('deep-start-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(deepResearchEn.form.topic), {
      target: { value: 'solar panel recycling' },
    });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() =>
      expect(repository.start).toHaveBeenCalledWith({
        topic: 'solar panel recycling',
      }),
    );
    // The job's page shows it working; this one would only say "already running".
    await waitFor(() => expect(push).toHaveBeenCalledWith('/deep-research/job-1'));
  });

  it.each(['4', '121', '7.5'])('says why %s searches cannot be started', async (typed) => {
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-start-submit');
    const field = screen.getByLabelText(deepResearchEn.form.maxQueries.replace('{max}', '120'));
    expect(screen.queryByTestId('deep-queries-error')).toBeNull();
    fireEvent.change(field, { target: { value: typed } });
    expect(screen.getByTestId('deep-queries-error').textContent).toBe(
      'Use a whole number from 5 to 120.',
    );
    expect(field.getAttribute('aria-invalid')).toBe('true');
  });

  it('draws the form and the list from the caps a customer is sent', async () => {
    const caps = { maxQueries: 120, maxPages: 40, maxMinutes: 30 };
    repository.eligibility.mockResolvedValue({ ...eligible, caps, startCaps: caps });
    repository.listPage.mockResolvedValue(page([{ ...listed, caps }]));
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByTestId('deep-start-submit')).toBeTruthy();
    expect((await screen.findAllByText('Solar panel recycling')).length).toBeGreaterThan(0);
  });

  it('starts the form on the default numbers, and lets a person raise it up to the plan maximum', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      startCaps: { maxQueries: 60, maxPages: 20, maxMinutes: 15 },
    });
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-start-submit');
    const field = screen.getByLabelText(
      deepResearchEn.form.maxQueries.replace('{max}', '120'),
    ) as HTMLInputElement;
    expect(field.placeholder).toBe('60');
    expect(field.max).toBe('120');
  });

  it('announces the typed number of searches and that a spending limit can stop it (30 Dec)', async () => {
    const caps = { maxQueries: 600, maxPages: 40, maxMinutes: 30 };
    repository.eligibility.mockResolvedValue({
      ...eligible,
      caps,
      startCaps: { ...caps, maxQueries: 150 },
    });
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-start-submit');
    fireEvent.change(
      screen.getByLabelText(deepResearchEn.form.maxQueries.replace('{max}', '600')),
      { target: { value: '400' } },
    );
    expect(screen.getByText(/up to 400 searches/)).toBeTruthy();
    expect(screen.queryByText(/up to 150 searches/)).toBeNull();
    expect(screen.getByTestId('deep-spend-stop').textContent).toBe(deepResearchEn.cost.spendStop);
  });

  it('chooses the report model with the chat picker, never a text box, and sends the focus', async () => {
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-start-submit');
    expect(screen.getByTestId('model-picker')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /model/i })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(deepResearchJobsEn.form.focusPlaceholder), {
      target: { value: 'only European sources' },
    });
    fireEvent.change(screen.getByLabelText(deepResearchEn.form.topic), {
      target: { value: 'solar panel recycling' },
    });
    repository.start.mockResolvedValue(job);
    fireEvent.click(screen.getByTestId('deep-start-submit'));
    await waitFor(() =>
      expect(repository.start).toHaveBeenCalledWith(
        expect.objectContaining({ focus: 'only European sources' }),
      ),
    );
  });

  it('shows how many jobs are left before the person decides', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      allowance: {
        limit: 5,
        used: 2,
        remaining: 3,
        priceMicroUsd: 1_000_000,
        creditAvailableMicroUsd: 5_000_000,
        exempt: false,
      },
    });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByTestId('deep-allowance')).toHaveProperty(
      'textContent',
      '3 of 5 included jobs left this month.',
    );
  });

  it('asks for paid consent every time, and only then starts', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      allowance: {
        limit: 5,
        used: 5,
        remaining: 0,
        priceMicroUsd: 1_000_000,
        creditAvailableMicroUsd: 5_000_000,
        exempt: false,
      },
    });
    repository.start.mockResolvedValue(job);
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-start-submit');
    fireEvent.change(screen.getByLabelText(deepResearchEn.form.topic), {
      target: { value: 'solar panel recycling' },
    });
    fireEvent.click(screen.getByTestId('deep-start-submit'));
    expect(await screen.findByTestId('deep-research-consent')).toBeTruthy();
    expect(repository.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('deep-research-consent-confirm'));
    await waitFor(() =>
      expect(repository.start).toHaveBeenCalledWith(
        expect.objectContaining({
          confirmedPaid: true,
          confirmedPriceMicroUsd: 1_000_000,
          topic: 'solar panel recycling',
        }),
      ),
    );
  });

  it('opens the consent box when the server says the job costs credit', async () => {
    repository.start.mockRejectedValue(
      new ApiClientError({
        message: 'consent',
        status: 409,
        code: 'DEEP_RESEARCH_CONSENT_REQUIRED',
      }),
    );
    repository.eligibility.mockResolvedValue({
      ...eligible,
      allowance: {
        limit: 5,
        used: 1,
        remaining: 4,
        priceMicroUsd: 1_000_000,
        creditAvailableMicroUsd: 5_000_000,
        exempt: false,
      },
    });
    render(wrap(<DeepResearchPage />));
    await screen.findByTestId('deep-allowance');
    fireEvent.change(screen.getByLabelText(deepResearchEn.form.topic), {
      target: { value: 'solar panel recycling' },
    });
    fireEvent.click(screen.getByTestId('deep-start-submit'));
    expect(await screen.findByTestId('deep-research-consent')).toBeTruthy();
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
    fireEvent.click(screen.getByTestId('deep-start-submit'));
    expect(await screen.findByText(deepResearchEn.refusal.alreadyRunning)).toBeTruthy();
  });

  it('asks for page one with the default size and lists the jobs in a table', async () => {
    repository.listPage.mockResolvedValue(page([listed], 51));
    render(wrap(<DeepResearchPage />));
    expect(await screen.findAllByText('Solar panel recycling')).not.toHaveLength(0);
    expect(repository.listPage).toHaveBeenCalledWith({ page: '1', limit: '25', order: 'desc' });
    expect(screen.getByTestId('pagination-next')).toBeTruthy();
  });

  it('reads page, size, search and filters from the URL', async () => {
    search.value = 'page=2&limit=50&q=solar&status=COMPLETED&sort=title&order=asc';
    repository.listPage.mockResolvedValue(page([listed], 120, 50, 2));
    render(wrap(<DeepResearchPage />));
    await waitFor(() =>
      expect(repository.listPage).toHaveBeenCalledWith({
        page: '2',
        limit: '50',
        order: 'asc',
        sort: 'title',
        q: 'solar',
        status: 'COMPLETED',
      }),
    );
  });

  it('ignores a page size outside 10, 25, 50, 100', async () => {
    search.value = 'limit=20';
    render(wrap(<DeepResearchPage />));
    await waitFor(() =>
      expect(repository.listPage).toHaveBeenCalledWith(expect.objectContaining({ limit: '25' })),
    );
  });

  it('writes a page change and a search into the URL', async () => {
    repository.listPage.mockResolvedValue(page([listed], 120, 25, 1));
    render(wrap(<DeepResearchPage />));
    fireEvent.click(await screen.findByTestId('pagination-next'));
    expect(replace).toHaveBeenCalledWith('/deep-research?page=2', { scroll: false });
    fireEvent.change(screen.getByTestId('deep-jobs-search'), { target: { value: 'solar' } });
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/deep-research?q=solar', { scroll: false }),
    );
  });

  it('offers exactly the page sizes 10, 25, 50 and 100', async () => {
    repository.listPage.mockResolvedValue(page([listed], 120));
    render(wrap(<DeepResearchPage />));
    fireEvent.click(await screen.findByTestId('pagination-rows-per-page'));
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(options).toEqual(['10', '25', '50', '100']);
  });

  it('says so when nothing matches, and when there are no jobs at all', async () => {
    search.value = 'q=zzz';
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText(deepResearchJobsEn.noMatchTitle)).toBeTruthy();
  });

  it('says there are no jobs yet', async () => {
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText(deepResearchJobsEn.emptyTitle)).toBeTruthy();
  });

  it('says the list failed and offers a retry', async () => {
    repository.listPage.mockRejectedValue(new Error('down'));
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByText(deepResearchJobsEn.errors.load)).toBeTruthy();
  });

  it('says a job that was asked to stop is stopping, not researching', async () => {
    repository.listPage.mockResolvedValue(page([{ ...listed, cancelRequested: true }]));
    render(wrap(<DeepResearchPage />));
    const badge = await screen.findAllByTestId('deep-job-job-1-status');
    expect(badge[0]?.textContent).toBe(deepResearchEn.actions.cancelling);
  });

  it('cancels a working job from its menu, only after the person confirms', async () => {
    repository.listPage.mockResolvedValue(page([listed]));
    repository.cancel.mockResolvedValue({ ...job, bundle: null });
    render(wrap(<DeepResearchPage />));
    const menu = await screen.findAllByTestId('deep-job-job-1-menu');
    fireEvent.pointerDown(menu[0] as HTMLElement, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId('deep-job-job-1-cancel'));
    expect(repository.cancel).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'deepResearchChat.cancel.confirm' }));
    await waitFor(() => expect(repository.cancel).toHaveBeenCalledWith('job-1'));
  });

  it('deletes a job only after the person confirms', async () => {
    repository.listPage.mockResolvedValue(
      page([{ ...listed, status: DeepResearchJobStatus.COMPLETED }]),
    );
    repository.remove.mockResolvedValue(undefined);
    render(wrap(<DeepResearchPage />));
    const menu = await screen.findAllByTestId('deep-job-job-1-menu');
    fireEvent.pointerDown(menu[0] as HTMLElement, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId('deep-job-job-1-delete'));
    expect(repository.remove).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: deepResearchJobsEn.actions.delete }));
    await waitFor(() => expect(repository.remove).toHaveBeenCalledWith('job-1'));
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
});

describe('the composer link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canOpen.mockReturnValue(true);
  });

  it.each([
    [DeepResearchRefusal.SWITCHED_OFF, false],
    [DeepResearchRefusal.NOT_ON_PLAN, false],
    [DeepResearchRefusal.NO_CREDIT_OR_LIMIT, true],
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
  const draft = {
    ...DEEP_RESEARCH_EMPTY_FORM,
    topic: 'solar panels',
    focus: '',
    model: null,
    questions: 'cost?\nx\n',
    maxQueries: '',
  };

  it('drops short question lines and refuses a number outside the caps', () => {
    expect(startRequestOf(draft, 100)?.questions).toEqual(['cost?']);
    expect(startRequestOf({ ...draft, maxQueries: '500' }, 100)).toBeNull();
    expect(startRequestOf({ ...draft, maxQueries: '2' }, 100)).toBeNull();
  });

  it('sends nothing for automatic and only a complete language or date choice', () => {
    expect(startRequestOf(draft, 100)).not.toHaveProperty('languageScope');
    const chosen = { ...draft, languageScope: DeepResearchLanguageScope.CHOSEN };
    expect(startRequestOf(chosen, 100)).toBeNull();
    expect(startRequestOf({ ...chosen, researchLanguages: ['sw'] }, 100)).toMatchObject({
      languageScope: 'CHOSEN',
      researchLanguages: ['sw'],
    });
    const custom = { ...draft, dateScope: DeepResearchDateScope.CUSTOM };
    expect(startRequestOf(custom, 100)).toBeNull();
    expect(
      startRequestOf({ ...custom, dateFrom: '2026-02-01', dateTo: '2026-01-01' }, 100),
    ).toBeNull();
    expect(startRequestOf({ ...custom, dateFrom: '2026-01-01' }, 100)).toMatchObject({
      dateScope: 'CUSTOM',
      dateFrom: '2026-01-01',
    });
  });
});

describe('deep research page for an administrator while it is not on for everyone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    search.value = '';
    canOpen.mockReturnValue(true);
    repository.listPage.mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 25, totalPages: 1 },
    });
  });

  it('opens with a short notice and a link to the switch while it is off, instead of the plain refusal', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      available: false,
      reason: DeepResearchRefusal.SWITCHED_OFF,
      caps: null,
      availability: DeepResearchAvailability.OFF,
    });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByTestId('deep-admin-off-notice')).toBeTruthy();
    expect(screen.getByTestId('deep-admin-notice-link').getAttribute('href')).toBe(
      '/research/deep-settings',
    );
    expect(screen.queryByTestId('deep-unavailable')).toBeNull();
  });

  it('shows the start form and an Admins only notice in the preview state', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      availability: DeepResearchAvailability.ADMINS,
    });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByTestId('deep-admin-preview-notice')).toBeTruthy();
    expect(screen.queryByTestId('deep-admin-off-notice')).toBeNull();
  });

  it('shows no notice to a person who was not told the state', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      available: false,
      reason: DeepResearchRefusal.SWITCHED_OFF,
      caps: null,
    });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByTestId('deep-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('deep-admin-off-notice')).toBeNull();
    expect(screen.queryByTestId('deep-admin-notice-link')).toBeNull();
  });
  it('links to the credit top-up when no credit or monthly limit is left, and to nothing else', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      available: false,
      reason: DeepResearchRefusal.NO_CREDIT_OR_LIMIT,
      caps: null,
    });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByTestId('deep-unavailable')).toBeTruthy();
    expect(screen.getByTestId('deep-topup-link').getAttribute('href')).toBe('/plan?topup=open');
  });

  it('links the "already running" notice to the running job', async () => {
    const row = { ...job, title: 'Solar', origin: 'PAGE', billing: 'INCLUDED', languages: ['en'] };
    repository.listPage.mockResolvedValue({
      data: [row],
      meta: { total: 1, page: 1, limit: 25, totalPages: 1 },
    });
    repository.eligibility.mockResolvedValue({
      ...eligible,
      available: false,
      reason: DeepResearchRefusal.ALREADY_RUNNING,
      caps: null,
    });
    render(wrap(<DeepResearchPage />));
    expect((await screen.findByTestId('deep-running-link')).getAttribute('href')).toBe(
      '/deep-research/job-1',
    );
  });

  it('shows no top-up link for another refusal', async () => {
    repository.eligibility.mockResolvedValue({
      ...eligible,
      available: false,
      reason: DeepResearchRefusal.ALREADY_RUNNING,
      caps: null,
    });
    render(wrap(<DeepResearchPage />));
    expect(await screen.findByTestId('deep-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('deep-topup-link')).toBeNull();
  });
  describe('the who-pays line', () => {
    const allowance = {
      limit: 3,
      used: 1,
      remaining: 2,
      priceMicroUsd: 1_000_000,
      creditAvailableMicroUsd: 9_000_000,
      exempt: false,
      maxCostMicroUsdPerJob: 1_000_000,
      budget: {
        minMicroUsd: 1_000_000,
        maxMicroUsd: 10_000_000,
        defaultMicroUsd: 2_000_000,
      },
    };

    it('says the job is paid from a held budget, not that no money is charged, for a bought job', async () => {
      search.value = 'budget=2000000';
      repository.eligibility.mockResolvedValue({ ...eligible, allowance });
      render(wrap(<DeepResearchPage />));
      expect(await screen.findByText(deepResearchJobsEn.budget.who)).toBeTruthy();
      expect(screen.queryByText(deepResearchEn.cost.who)).toBeNull();
    });

    it('keeps the no-money line for an included job', async () => {
      repository.eligibility.mockResolvedValue({ ...eligible, allowance });
      render(wrap(<DeepResearchPage />));
      expect(await screen.findByText(deepResearchEn.cost.who)).toBeTruthy();
      expect(screen.queryByText(deepResearchJobsEn.budget.who)).toBeNull();
    });
  });
});
