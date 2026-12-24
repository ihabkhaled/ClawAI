// ADR-258: clips of a video on the user's own connected YouTube channel can be uploaded from the
// finished job. With no channel connected the page says how; a refused upload has its own words.
import { HighlightErrorCode, HighlightYoutubeAvailability } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightClipGrid } from '@/components/highlights/highlight-clip-grid';
import { Locale } from '@/enums/locale.enum';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import type { HighlightClipGridProps } from '@/types/highlight-component.types';
import { englishT, highlightClip, highlightJob } from '@/utilities/__tests__/highlight-ui.fixture';
import { needsOwnYoutubeChannel } from '@/utilities/highlight-clip.utility';
import { highlightErrorMessageKey } from '@/utilities/highlight-format.utility';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { createMediaToken: vi.fn(), updateClip: vi.fn(), deleteClip: vi.fn() },
}));

function mount(
  job: Partial<Parameters<typeof highlightJob>[0]>,
  canCreate = true,
): { openPublish: ReturnType<typeof vi.fn> } {
  const openPublish = vi.fn();
  const clip = highlightClip();
  const page = {
    t: englishT,
    locale: 'en',
    access: { canCreate },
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
    openPublish,
    tiktok: { canPost: false, needsOwnChannel: false },
  } as unknown as HighlightClipGridProps['page'];
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <HighlightClipGrid page={page} job={highlightJob(job)} />
    </Wrapper>,
  );
  return { openPublish };
}

const youtubeLink = { platform: 'YOUTUBE' };

describe('a finished YouTube-link job', () => {
  it('says how to upload clips of your own videos when no channel is connected', () => {
    mount({ ...youtubeLink, youtubeUpload: HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE });

    const link = screen.getByRole('link', {
      name: 'Connect your YouTube channel to upload clips of your own videos.',
    });
    expect(link).toHaveAttribute('href', '/highlights?panel=youtube');
    expect(screen.queryByRole('button', { name: 'Upload all to YouTube' })).toBeNull();
  });

  it('offers the existing Upload all button, and no connect line, when a channel is connected', () => {
    mount({ ...youtubeLink, youtubeUpload: HighlightYoutubeAvailability.AVAILABLE });

    expect(screen.getByRole('button', { name: 'Upload all to YouTube' })).toBeInTheDocument();
    expect(screen.queryByTestId('highlight-own-youtube-note')).toBeNull();
  });

  it('shows no connect line to someone who cannot start work', () => {
    mount({ ...youtubeLink, youtubeUpload: HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE }, false);

    expect(screen.queryByTestId('highlight-own-youtube-note')).toBeNull();
  });

  it('shows no connect line for another source', () => {
    mount({ platform: 'vimeo', youtubeUpload: HighlightYoutubeAvailability.NOT_CONFIGURED });

    expect(screen.queryByTestId('highlight-own-youtube-note')).toBeNull();
  });
});

describe('needsOwnYoutubeChannel', () => {
  it.each([
    ['YOUTUBE', HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE, true],
    ['youtube', HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE, true],
    ['YOUTUBE', HighlightYoutubeAvailability.AVAILABLE, false],
    ['YOUTUBE', HighlightYoutubeAvailability.DISABLED, false],
    ['TWITCH', HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE, false],
  ])('%s with %s is %s', (platform, youtubeUpload, expected) => {
    expect(needsOwnYoutubeChannel({ platform, youtubeUpload })).toBe(expected);
  });
});

const KEYS = [
  'highlights.publication.connectOwnChannel',
  'highlights.errors.youtubeSourceNotOwned',
  // ADR-260
  'highlights.errors.youtubeOwnershipUnverified',
  'highlights.youtube.pickerOpen',
  'highlights.youtube.pickerTitle',
  'highlights.youtube.pickerLoading',
  'highlights.youtube.pickerEmpty',
  'highlights.youtube.pickerError',
  'highlights.youtube.pickerMore',
  'highlights.youtube.pickerStudio',
  'highlights.youtube.pickerStudioHint',
];
const text = (locale: Locale, key: string): string =>
  resolveTranslation(getDictionary(locale), key);

describe('the refusal when the video is not on the connected channel', () => {
  it('has its own sentence', () => {
    const key = highlightErrorMessageKey(HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED);

    expect(key).toBe('highlights.errors.youtubeSourceNotOwned');
    expect(englishT(key)).toBe(
      'This video is not on the YouTube channel you connected, so its clips cannot be uploaded there.',
    );
  });

  it('names an unanswered ownership check with its own sentence, not the "not available" one (ADR-260)', () => {
    const key = highlightErrorMessageKey(HighlightErrorCode.HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED);

    expect(key).toBe('highlights.errors.youtubeOwnershipUnverified');
    expect(englishT(key)).toBe(
      'We could not confirm that this video is on your connected YouTube channel. Please try again in a few minutes.',
    );
    expect(key).not.toBe(
      highlightErrorMessageKey(HighlightErrorCode.HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED),
    );
  });

  it.each(Object.values(Locale))('%s has every new sentence, translated', (locale) => {
    for (const key of KEYS) {
      const value = text(locale, key);
      expect([key, value.trim().length > 0, value === key]).toEqual([key, true, false]);
      if (locale !== Locale.EN) {
        expect([key, value]).not.toEqual([key, text(Locale.EN, key)]);
      }
    }
  });
});
