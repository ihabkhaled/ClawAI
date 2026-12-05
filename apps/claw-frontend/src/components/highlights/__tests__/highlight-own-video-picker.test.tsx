// ADR-260: "Pick one of my YouTube videos" on step 1 of the wizard.
import { HighlightErrorCode, HighlightYoutubeAccountStatus } from '@claw/shared-types';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HighlightOwnVideoPicker } from '@/components/highlights/highlight-own-video-picker';
import { HighlightSourceStep } from '@/components/highlights/highlight-source-step';
import { HighlightSourceTab, HighlightUploadPhase } from '@/enums/highlight.enum';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { englishT, highlightConfig } from '@/utilities/__tests__/highlight-ui.fixture';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/components/highlights/highlight-plan-limits', () => ({
  HighlightPlanLimits: () => null,
}));
vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { listVideos: vi.fn(), listLiveStreams: vi.fn() },
}));

afterEach(() => vi.clearAllMocks());

const PAGE = {
  items: [
    { videoId: 'aaaaaaaaaaa', title: 'My trip to the coast', durationSeconds: 3725 },
    { videoId: 'bbbbbbbbbbb', title: 'Live stream', durationSeconds: null },
  ],
  nextCursor: null,
};

function mount(onPickUrl = vi.fn()) {
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <HighlightOwnVideoPicker accountId="acc-1" onPickUrl={onPickUrl} t={englishT} />
    </Wrapper>,
  );
  return { onPickUrl };
}

describe('the picker of the channel own videos', () => {
  it('shows only the button until it is opened, and does not ask the server', () => {
    mount();

    expect(
      screen.getByRole('button', { name: 'Pick one of my YouTube videos' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region')).toBeNull();
    expect(highlightYoutubeRepository.listVideos).not.toHaveBeenCalled();
  });

  it('lists the titles and lengths as text, with no remote image', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(PAGE);
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));

    const region = await screen.findByRole('region', { name: 'Your YouTube videos' });
    await within(region).findByText('My trip to the coast');
    expect(within(region).getByText('1:02:05')).toBeInTheDocument();
    expect(within(region).getByText('Live stream')).toBeInTheDocument();
    expect(region.querySelector('img')).toBeNull();
    expect(highlightYoutubeRepository.listVideos).toHaveBeenCalledWith('acc-1', null);
  });

  it('offers Open in YouTube Studio on each row, to a new tab, without leaking the opener', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(PAGE);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));

    const links = await screen.findAllByRole('link', { name: 'Open in YouTube Studio' });

    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://studio.youtube.com/video/aaaaaaaaaaa/edit',
      'https://studio.youtube.com/video/bbbbbbbbbbb/edit',
    ]);
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
    }
    expect(screen.getByText(/download the original and use the upload tab/u)).toBeInTheDocument();
  });

  it('gives the watch address of the chosen video to the link field', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(PAGE);
    const { onPickUrl } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));

    fireEvent.click(await screen.findByRole('button', { name: /My trip to the coast/u }));

    expect(onPickUrl).toHaveBeenCalledWith('https://www.youtube.com/watch?v=aaaaaaaaaaa');
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
  });

  it('says so when the channel has no videos', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    mount();

    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));

    expect(await screen.findByText('No videos were found on your channel.')).toBeInTheDocument();
  });

  it('offers Load more while there is a next page', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos)
      .mockResolvedValueOnce({ ...PAGE, nextCursor: 'p2' })
      .mockResolvedValueOnce({
        items: [{ videoId: 'ccccccccccc', title: 'Third', durationSeconds: 10 }],
        nextCursor: null,
      });
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Third')).toBeInTheDocument();
    expect(highlightYoutubeRepository.listVideos).toHaveBeenLastCalledWith('acc-1', 'p2');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows a failure as an alert with a retry, and the reconnect sentence for a refused grant', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos)
      .mockRejectedValueOnce(
        Object.assign(new Error('x'), { code: HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED }),
      )
      .mockRejectedValueOnce(
        Object.assign(new Error('x'), {
          code: HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED,
        }),
      );
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your videos could not be loaded right now. Try again.');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Reconnect your YouTube channel and give upload access.',
      ),
    );
  });
});

describe('the live streams tab', () => {
  function openLive() {
    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Live streams' }), { button: 0 });
  }

  beforeEach(() => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(PAGE);
  });

  it('lists past live streams under their own tab and picks one like a video', async () => {
    vi.mocked(highlightYoutubeRepository.listLiveStreams).mockResolvedValue({
      items: [{ videoId: 'sssssssssss', title: 'Friday stream', durationSeconds: 7200 }],
      nextCursor: null,
    });
    const { onPickUrl } = mount();
    openLive();

    fireEvent.click(await screen.findByRole('button', { name: /Friday stream/u }));

    expect(onPickUrl).toHaveBeenCalledWith('https://www.youtube.com/watch?v=sssssssssss');
  });

  it('says there are no past live streams', async () => {
    vi.mocked(highlightYoutubeRepository.listLiveStreams).mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    mount();
    openLive();

    expect(
      await screen.findByText('No finished live streams were found on your channel.'),
    ).toBeInTheDocument();
  });

  it('says live streaming is not enabled on the channel, without an error', async () => {
    vi.mocked(highlightYoutubeRepository.listLiveStreams).mockResolvedValue({
      items: [],
      nextCursor: null,
      liveStreamingNotEnabled: true,
    });
    mount();
    openLive();

    expect(
      await screen.findByText('Live streaming is not enabled on this YouTube channel.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('No finished live streams were found on your channel.')).toBeNull();
  });
});

function wizardWith(accounts: unknown[]): HighlightWizardStepProps['wizard'] {
  const config = highlightConfig();
  return {
    t: englishT,
    locale: 'en',
    config: { config, isLoading: false, isError: false },
    form: createHighlightForm(config, 'en'),
    youtube: { accounts },
    source: {
      probe: null,
      isChecking: false,
      error: null,
      canCheck: false,
      setUrl: vi.fn(),
      check: vi.fn(),
      tab: HighlightSourceTab.LINK,
      setTab: vi.fn(),
      fileSourceAvailable: false,
      upload: { phase: HighlightUploadPhase.IDLE },
      canUploadInstead: false,
      uploadInstead: vi.fn(),
      pickVideo: vi.fn(),
    },
  } as unknown as HighlightWizardStepProps['wizard'];
}

describe('the source step', () => {
  const account = {
    id: 'acc-1',
    channelId: 'UC1',
    channelTitle: 'My channel',
    status: HighlightYoutubeAccountStatus.ACTIVE,
    connectedAt: '2026-12-01T00:00:00.000Z',
  };

  it('has no picker for a user with no connected channel', () => {
    const Wrapper = createHighlightWrapper();
    render(
      <Wrapper>
        <HighlightSourceStep wizard={wizardWith([])} />
      </Wrapper>,
    );

    expect(screen.queryByTestId('highlight-own-video-picker')).toBeNull();
    expect(screen.getByLabelText('Video link', { selector: 'input' })).toBeInTheDocument();
  });

  it('has the picker next to the link field for a user with a connected channel, and a chosen video runs the check', async () => {
    vi.mocked(highlightYoutubeRepository.listVideos).mockResolvedValue(PAGE);
    const wizard = wizardWith([account]);
    const Wrapper = createHighlightWrapper();
    render(
      <Wrapper>
        <HighlightSourceStep wizard={wizard} />
      </Wrapper>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pick one of my YouTube videos' }));
    fireEvent.click(await screen.findByRole('button', { name: /My trip to the coast/u }));

    expect(wizard.source.pickVideo).toHaveBeenCalledWith(
      'https://www.youtube.com/watch?v=aaaaaaaaaaa',
    );
    expect(screen.getByLabelText('Video link', { selector: 'input' })).toBeInTheDocument();
  });
});
