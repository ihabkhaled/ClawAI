import {
  FeatureDenialReason,
  HighlightErrorCode,
  HighlightJobStatus,
  HighlightYoutubeAccountStatus,
  HighlightYoutubeAvailability,
  ProductFeature,
} from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import NewHighlightPage from '@/app/(portal)/highlights/new/page';
import HighlightsPage from '@/app/(portal)/highlights/page';
import { HighlightPublishDialog } from '@/components/highlights/highlight-publish-dialog';
import { FeatureAccessStatus } from '@/enums/feature-access-status.enum';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import type { FeatureAccessView } from '@/types/feature-access.types';
import {
  englishT,
  highlightClip,
  highlightConfig,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';
import { toFeatureAccessView } from '@/utilities/feature-access.utility';

const viewer = vi.hoisted(() => ({ hidden: null as FeatureAccessView | null }));

vi.mock('@/hooks/feature-access/use-feature-access', async () => {
  const { allowedFeatureAccess } = await import('@/test/fixtures/feature-access.fixture');
  return {
    useFeatureAccess: (feature: ProductFeature) => viewer.hidden ?? allowedFeatureAccess(feature),
  };
});

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/chat/use-available-models', () => ({
  useAvailableModels: () => ({ groupedModels: [], isLoading: false }),
}));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { getConfig: vi.fn(), listJobs: vi.fn(), publishClip: vi.fn() },
}));
vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { listAccounts: vi.fn() },
}));

vi.mock('@/repositories/highlights/highlight-tiktok.repository', () => ({
  highlightTiktokRepository: { listAccounts: vi.fn() },
}));

const FEATURE_OFF =
  'New highlight work is paused right now. You can still open your jobs, download results whose download time has not ended, and delete jobs.';

beforeEach(() => {
  vi.mocked(highlightRepository.getConfig).mockResolvedValue(highlightConfig());
  vi.mocked(highlightRepository.listJobs).mockResolvedValue({
    items: [highlightJob({ status: HighlightJobStatus.COMPLETED, title: 'Finished video' })],
    nextCursor: null,
  });
  vi.mocked(highlightTiktokRepository.listAccounts).mockResolvedValue({
    availability: HighlightYoutubeAvailability.AVAILABLE,
    items: [],
  });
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

afterEach(() => {
  viewer.hidden = null;
  vi.clearAllMocks();
});

function mount(node: React.ReactElement): void {
  const Wrapper = createHighlightWrapper();
  render(<Wrapper>{node}</Wrapper>);
}

describe('/highlights', () => {
  it('lists the jobs with a way to start a new one', async () => {
    mount(<HighlightsPage />);
    await screen.findByText('Finished video');
    expect(screen.getByRole('link', { name: 'New highlight job' })).toHaveAttribute(
      'href',
      '/highlights/new',
    );
  });

  it('links to the public page that explains the feature, in the language of the app', async () => {
    mount(<HighlightsPage />);

    expect(await screen.findByRole('link', { name: 'How Highlight Studio works' })).toHaveAttribute(
      'href',
      '/en/features/highlight-studio',
    );
  });

  it('shows the limits of the plan under the header: jobs used, longest video, clips, daily limit', async () => {
    mount(<HighlightsPage />);

    const limits = await screen.findByTestId('highlight-plan-limits');
    expect(limits).toHaveTextContent('1 of 4 Highlight jobs used this month');
    expect(limits).toHaveTextContent('Longest video: 1 hr');
    expect(limits).toHaveTextContent('Up to 10 clips per job');
    expect(limits).toHaveTextContent('Up to 3 jobs a day');
    expect(screen.getByRole('button', { name: 'Compare plans' })).toBeInTheDocument();
  });

  it('shows no limits while the feature is off', async () => {
    vi.mocked(highlightRepository.getConfig).mockResolvedValue(
      highlightConfig({ featureAvailable: false }),
    );
    mount(<HighlightsPage />);
    await screen.findByText('Finished video');

    expect(screen.queryByTestId('highlight-plan-limits')).not.toBeInTheDocument();
  });

  it('keeps own jobs visible and hides the new button while the feature is off', async () => {
    vi.mocked(highlightRepository.getConfig).mockResolvedValue(
      highlightConfig({ featureAvailable: false }),
    );
    mount(<HighlightsPage />);
    await screen.findByText(FEATURE_OFF);
    await screen.findByText('Finished video');
    expect(screen.queryByRole('link', { name: 'New highlight job' })).not.toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    vi.mocked(highlightRepository.listJobs).mockResolvedValue({ items: [], nextCursor: null });
    mount(<HighlightsPage />);
    await screen.findByText('No highlight jobs yet');
  });

  it('shows an error with a retry', async () => {
    vi.mocked(highlightRepository.listJobs).mockRejectedValue(new Error('x'));
    mount(<HighlightsPage />);
    await screen.findByText('Your jobs could not be loaded.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('/highlights/new', () => {
  it('says the page is not available when the plan hides the feature', () => {
    viewer.hidden = toFeatureAccessView(ProductFeature.HIGHLIGHTS, {
      status: FeatureAccessStatus.HIDDEN,
      reason: FeatureDenialReason.PLAN_HIDDEN,
    });
    mount(<NewHighlightPage />);
    expect(screen.getByTestId('feature-unavailable')).toBeInTheDocument();
    expect(screen.queryByLabelText('Video link')).not.toBeInTheDocument();
  });

  it('shows the form only when the plan may start a job', async () => {
    vi.mocked(highlightRepository.getConfig).mockResolvedValue(
      highlightConfig({
        planAllowed: false,
        refusal: HighlightErrorCode.HIGHLIGHT_MONTHLY_JOB_LIMIT,
      }),
    );
    mount(<NewHighlightPage />);
    await screen.findByText('You reached the monthly job limit of your plan.');
    expect(screen.queryByLabelText('Video link')).not.toBeInTheDocument();
  });

  it('shows the limits of the plan on step 1, with the plans compared', async () => {
    mount(<NewHighlightPage />);
    const limits = await screen.findByTestId('highlight-plan-limits');

    expect(limits).toHaveTextContent('1 of 4 Highlight jobs used this month');
    expect(limits).toHaveTextContent('Longest video: 1 hr');
    expect(screen.getByRole('button', { name: 'Compare plans' })).toBeInTheDocument();
  });

  it('starts on the link step and cannot go on without a checked link', async () => {
    mount(<NewHighlightPage />);
    await screen.findByLabelText('Video link', { selector: 'input' });
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check link' })).toBeDisabled();
    expect(screen.getByText('1. Video')).toHaveAttribute('aria-current', 'step');
  });
});

describe('upload dialog', () => {
  it('stays blocked until the rights and all three questions are answered', async () => {
    mount(
      <HighlightPublishDialog
        job={highlightJob()}
        clips={[highlightClip()]}
        target={{ clipId: 'clip-1' }}
        rightsVersion="highlight-rights-v1"
        onClose={vi.fn()}
      />,
    );
    const submit = await screen.findByRole('button', { name: 'Upload' });
    expect(submit).toBeDisabled();
    await waitFor(() =>
      expect(screen.getByTestId('highlight-blocker')).toHaveTextContent(
        'Confirm your rights to the video to upload.',
      ),
    );
    expect(screen.getAllByText('Choose an answer')).toHaveLength(3);
    expect(screen.getByText('Private')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /I confirm that I own/u }));
    expect(screen.getByTestId('highlight-blocker')).toHaveTextContent(
      'Answer all three YouTube questions.',
    );
    expect(submit).toBeDisabled();
    expect(highlightRepository.publishClip).not.toHaveBeenCalled();
  });
});
