import { HighlightYoutubeAccountStatus } from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { YoutubeCallbackView } from '@/components/highlights/youtube-callback-view';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

import { createHighlightWrapper } from './highlight-query-wrapper';

const replace = vi.fn();
let query = 'code=the-code&state=the-state';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { completeOauth: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
  query = 'code=the-code&state=the-state';
});

function mount(): void {
  const Wrapper = createHighlightWrapper();
  render(
    <StrictMode>
      <Wrapper>
        <YoutubeCallbackView />
      </Wrapper>
    </StrictMode>,
  );
}

describe('YouTube OAuth callback', () => {
  it('strips the query and posts the code exactly once, even in Strict Mode', async () => {
    vi.mocked(highlightYoutubeRepository.completeOauth).mockResolvedValue({
      id: 'a',
      channelId: 'c',
      channelTitle: 'My channel',
      status: HighlightYoutubeAccountStatus.ACTIVE,
      connectedAt: '2026-11-29T00:00:00.000Z',
    });
    mount();
    await screen.findByText('Connected to My channel.');
    expect(replace).toHaveBeenCalledWith('/highlights/youtube/callback');
    expect(highlightYoutubeRepository.completeOauth).toHaveBeenCalledTimes(1);
    expect(highlightYoutubeRepository.completeOauth).toHaveBeenCalledWith({
      code: 'the-code',
      state: 'the-state',
    });
    expect(screen.queryByText(/the-code/u)).not.toBeInTheDocument();
  });

  it('shows a translated reason, never the server text', async () => {
    vi.mocked(highlightYoutubeRepository.completeOauth).mockRejectedValue(
      Object.assign(new Error('raw server words'), {
        code: 'HIGHLIGHT_YOUTUBE_NO_CHANNEL',
        status: 400,
      }),
    );
    mount();
    await screen.findByText('This Google account has no YouTube channel.');
    expect(screen.queryByText('raw server words')).not.toBeInTheDocument();
  });

  it('posts nothing when the user refused access', async () => {
    query = 'error=access_denied&state=s';
    mount();
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(
      screen.getByText('You did not give access, so nothing was connected.'),
    ).toBeInTheDocument();
    expect(highlightYoutubeRepository.completeOauth).not.toHaveBeenCalled();
  });
});
