import {
  HighlightAspect,
  HighlightCategory,
  HighlightSourceKind,
  HighlightUploadStatus,
  HighlightVisibility,
  HighlightYoutubeAccountStatus,
  HighlightYoutubeAvailability,
  Locale,
} from '@claw/shared-types';
import type {
  ProductFeature,
  HighlightJobDetail,
  HighlightProbeResponse,
  HighlightRetryDraftResponse,
} from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import NewHighlightPage from '@/app/(portal)/highlights/new/page';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import {
  englishT,
  highlightConfig,
  highlightEstimate,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/hooks/feature-access/use-feature-access', async () => {
  const { allowedFeatureAccess } = await import('@/test/fixtures/feature-access.fixture');
  return { useFeatureAccess: (feature: ProductFeature) => allowedFeatureAccess(feature) };
});
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: englishT, locale: 'en' }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams('retry=job-1'),
}));
vi.mock('@/hooks/chat/use-available-models', () => {
  const groupedModels = [
    {
      provider: 'GEMINI',
      label: 'Google Gemini',
      models: ['m1', 'm2', 'm3', 'm4'].map((model) => ({
        provider: 'GEMINI',
        model,
        displayName: model,
        isLocked: false,
      })),
    },
  ];
  return { useAvailableModels: () => ({ groupedModels, isLoading: false }) };
});
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: {
    getConfig: vi.fn(),
    getRetryDraft: vi.fn(),
    probeSource: vi.fn(),
    estimate: vi.fn(),
    checkModelEligibility: vi.fn(),
    createJob: vi.fn(),
    getUpload: vi.fn(),
    cancelUpload: vi.fn(),
  },
}));
vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { listAccounts: vi.fn() },
}));

const repo = vi.mocked(highlightRepository);

function probe(overrides: Partial<HighlightProbeResponse> = {}): HighlightProbeResponse {
  return {
    probeToken: 'probe-retry',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    platform: 'vimeo',
    watchUrl: 'https://vimeo.com/1',
    title: 'Old video',
    durationMs: 600_000,
    width: null,
    height: null,
    youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
    ...overrides,
  };
}

function draft(overrides: Partial<HighlightRetryDraftResponse> = {}): HighlightRetryDraftResponse {
  return {
    sourceKind: HighlightSourceKind.LINK,
    link: 'https://vimeo.com/1',
    upload: null,
    settings: {
      outputLanguage: Locale.AR,
      aspect: HighlightAspect.PORTRAIT,
      clipCount: 4,
      clipMinMs: 25_000,
      clipMaxMs: 50_000,
      categories: [HighlightCategory.FUNNY],
      userNote: 'pricing',
      styleInstructions: 'Native Egyptian Arabic',
    },
    models: ['m1', 'm2', 'm3'].map((model) => ({ provider: 'GEMINI', model })),
    publish: {
      visibility: HighlightVisibility.UNLISTED,
      autoUpload: true,
      youtubeAccountId: 'acc-1',
      madeForKids: false,
      paidPromotion: false,
      syntheticMedia: false,
      notifySubscribers: false,
    },
    ...overrides,
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  repo.getConfig.mockResolvedValue(highlightConfig());
  repo.getRetryDraft.mockResolvedValue(draft());
  repo.probeSource.mockResolvedValue(probe());
  repo.estimate.mockResolvedValue(highlightEstimate());
  repo.checkModelEligibility.mockImplementation(async (refs) =>
    refs.map((ref) => ({ ...ref, supportsVision: true, refusal: null })),
  );
  repo.createJob.mockResolvedValue(highlightJob({ id: 'job-2' }) as HighlightJobDetail);
  repo.cancelUpload.mockResolvedValue(undefined);
  vi.mocked(highlightYoutubeRepository.listAccounts).mockResolvedValue({
    availability: HighlightYoutubeAvailability.AVAILABLE,
    items: [
      {
        id: 'acc-1',
        channelId: 'c',
        channelTitle: 'My channel',
        status: HighlightYoutubeAccountStatus.ACTIVE,
        connectedAt: '2026-11-29T00:00:00.000Z',
      },
    ],
  });
});

afterEach(() => vi.clearAllMocks());

function mount(): { unmount: () => void } {
  const Wrapper = createHighlightWrapper();
  return render(
    <Wrapper>
      <NewHighlightPage />
    </Wrapper>,
  );
}

const atPriceStep = async (): Promise<void> => {
  await waitFor(
    () => expect(screen.getByText('4. Price and start')).toHaveAttribute('aria-current', 'step'),
    { timeout: 4000 },
  );
};

const startButton = (): HTMLElement =>
  screen.getByRole('button', { name: englishT('highlights.estimate.start') });

describe('retry of a link job', () => {
  it('checks the link again, stops at the price and creates nothing by itself', async () => {
    mount();
    await atPriceStep();

    expect(repo.getRetryDraft).toHaveBeenCalledWith('job-1');
    expect(repo.probeSource).toHaveBeenCalledWith({ url: 'https://vimeo.com/1' });
    expect(screen.getByText(englishT('highlights.retry.prefilled'))).toBeInTheDocument();
    await waitFor(() => expect(startButton()).toBeEnabled(), { timeout: 4000 });
    expect(repo.createJob).not.toHaveBeenCalled();
  });

  it('starts only on confirmation, with the same choices and a fresh key', async () => {
    mount();
    await atPriceStep();
    await userEvent.click(screen.getByRole('checkbox', { name: /I confirm that I own/u }));
    await waitFor(() => expect(startButton()).toBeEnabled(), { timeout: 4000 });
    await userEvent.click(startButton());
    await waitFor(() => expect(repo.createJob).toHaveBeenCalledTimes(1));

    const [request, key] = repo.createJob.mock.calls[0] ?? [];
    expect(request).toMatchObject({
      probeToken: 'probe-retry',
      settings: draft().settings,
      models: draft().models,
      publish: {
        autoUpload: true,
        visibility: HighlightVisibility.UNLISTED,
        youtubeAccountId: 'acc-1',
        madeForKids: false,
      },
    });
    expect(key).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it('stays at the judges and names a model that can no longer be used', async () => {
    repo.getRetryDraft.mockResolvedValue(
      draft({ models: ['m1', 'm2', 'gone'].map((model) => ({ provider: 'GEMINI', model })) }),
    );
    mount();

    expect(
      await screen.findByText(englishT('highlights.retry.modelsGone', { models: 'gone' })),
    ).toBeInTheDocument();
    expect(screen.getByText('2. AI judges')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    await userEvent.click(
      screen.getByRole('button', {
        name: `${englishT('highlights.wizard.modelsRemove', { model: 'gone' })}, ${englishT(
          'highlights.retry.modelUnavailable',
        )}`,
      }),
    );
    expect(
      screen.queryByText(englishT('highlights.retry.modelsGone', { models: 'gone' })),
    ).not.toBeInTheDocument();
    expect(repo.createJob).not.toHaveBeenCalled();
  });

  it('keeps the link and stays on step 1 when the link cannot be read now', async () => {
    repo.probeSource.mockRejectedValue(new Error('blocked'));
    mount();

    await screen.findByRole('alert');
    expect(screen.getByLabelText('Video link', { selector: 'input' })).toHaveValue(
      'https://vimeo.com/1',
    );
    expect(screen.getByText('1. Video')).toHaveAttribute('aria-current', 'step');
  });

  it('says so, and offers another try, when the earlier job cannot be read', async () => {
    repo.getRetryDraft.mockRejectedValue(new Error('nope'));
    mount();

    expect(await screen.findByText(englishT('highlights.retry.loadError'))).toBeInTheDocument();
    expect(repo.probeSource).not.toHaveBeenCalled();
  });
});

describe('retry of an uploaded-file job', () => {
  const uploadDraft = (): HighlightRetryDraftResponse =>
    draft({
      sourceKind: HighlightSourceKind.UPLOAD,
      link: null,
      publish: null,
      upload: {
        id: 'up-kept',
        status: HighlightUploadStatus.READY,
        sizeBytes: 10,
        chunkBytes: 4,
        totalChunks: 3,
        receivedChunks: [0, 1, 2],
        errorCode: null,
        source: probe({ platform: 'UPLOAD', watchUrl: '', title: null }),
        expiresAt: '2026-12-05T00:00:00.000Z',
      },
    });

  it('reuses the kept file and never drops it when the page is left', async () => {
    repo.getRetryDraft.mockResolvedValue(uploadDraft());
    const page = mount();
    await atPriceStep();

    expect(screen.getByText(englishT('highlights.retry.keptUpload'))).toBeInTheDocument();
    expect(repo.probeSource).not.toHaveBeenCalled();
    page.unmount();
    expect(repo.cancelUpload).not.toHaveBeenCalled();
    expect(repo.createJob).not.toHaveBeenCalled();
  });

  it('asks to pick the file again when it is no longer kept', async () => {
    repo.getRetryDraft.mockResolvedValue({ ...uploadDraft(), upload: null });
    mount();

    expect(await screen.findByText(englishT('highlights.retry.fileGone'))).toBeInTheDocument();
    expect(screen.getByTestId('highlight-upload-panel')).toBeInTheDocument();
    expect(screen.getByText('1. Video')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
});
