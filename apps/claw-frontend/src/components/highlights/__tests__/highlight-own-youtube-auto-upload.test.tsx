// ADR-260: the auto-upload choice at creation for a YouTube link, and the note on the finished job.
import { HighlightErrorCode, HighlightYoutubeAvailability } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightClipGrid } from '@/components/highlights/highlight-clip-grid';
import { HighlightPublishStep } from '@/components/highlights/highlight-publish-step';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import type {
  HighlightClipGridProps,
  HighlightWizardStepProps,
} from '@/types/highlight-component.types';
import {
  englishT,
  highlightClip,
  highlightConfig,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: englishT, locale: 'en' }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/components/highlights/highlight-estimate-card', () => ({
  HighlightEstimateCard: () => null,
}));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { createMediaToken: vi.fn(), updateClip: vi.fn(), deleteClip: vi.fn() },
}));

function publishStep(platform: string, availability: HighlightYoutubeAvailability) {
  const config = highlightConfig();
  const wizard = {
    t: englishT,
    locale: 'en',
    config: { config },
    form: createHighlightForm(config, 'en'),
    patch: vi.fn(),
    youtube: { accounts: [], isLoading: false },
    source: {
      probe: {
        probeToken: 't',
        expiresAt: '2026-12-03T12:00:00.000Z',
        platform,
        watchUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
        title: 'A talk',
        durationMs: 60_000,
        width: null,
        height: null,
        youtubeUpload: availability,
      },
    },
    start: { rightsAccepted: false, setRightsAccepted: vi.fn(), blocker: null },
  } as unknown as HighlightWizardStepProps['wizard'];
  render(<HighlightPublishStep wizard={wizard} />);
}

describe('step 4 for a YouTube link', () => {
  it('shows the auto-upload checkbox when the check says the user has a working channel', () => {
    publishStep('YOUTUBE', HighlightYoutubeAvailability.AVAILABLE);

    expect(
      screen.getByRole('checkbox', {
        name: /Upload the clips to my YouTube channel when they are ready/u,
      }),
    ).toBeInTheDocument();
  });

  it('shows no checkbox while the check still says the source is YouTube (no channel)', () => {
    publishStep('YOUTUBE', HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE);

    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

function grid(job: Partial<Parameters<typeof highlightJob>[0]>) {
  const clip = highlightClip();
  const page = {
    t: englishT,
    locale: 'en',
    access: { canCreate: true },
    config: { config: { featureAvailable: true } },
    data: { clips: [clip], isClipsLoading: false, isClipsError: false, refresh: vi.fn() },
    visibleClips: [clip],
    categories: [],
    sort: 'rank',
    category: null,
    setSort: vi.fn(),
    setCategory: vi.fn(),
    playingClipId: null,
    setPlayingClipId: vi.fn(),
    openPublish: vi.fn(),
    tiktok: { canPost: false, needsOwnChannel: false },
  } as unknown as HighlightClipGridProps['page'];
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <HighlightClipGrid page={page} job={highlightJob(job)} />
    </Wrapper>,
  );
}

describe('the finished job whose auto-upload sent nothing', () => {
  it('says it with the existing message of the code the server kept', () => {
    grid({
      platform: 'YOUTUBE',
      youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
      autoUploadNote: HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED,
    });

    expect(screen.getByTestId('highlight-auto-upload-note')).toHaveTextContent(
      'This video is not on the YouTube channel you connected, so its clips cannot be uploaded there.',
    );
  });

  it('says nothing when the server kept nothing', () => {
    grid({ platform: 'YOUTUBE', youtubeUpload: HighlightYoutubeAvailability.AVAILABLE });
    expect(screen.queryByTestId('highlight-auto-upload-note')).toBeNull();
  });

  it('says nothing when the note is null', () => {
    grid({ platform: 'YOUTUBE', autoUploadNote: null });
    expect(screen.queryByTestId('highlight-auto-upload-note')).toBeNull();
  });
});
