import {
  HighlightErrorCode,
  HighlightPublicationStatus,
  type HighlightPublicationView,
  HighlightRenditionAspect,
  HighlightVisibility,
} from '@claw/shared-types';
import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightPublicationRow } from '@/components/highlights/highlight-publication-row';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: {
    cancelPublication: vi.fn(),
    retryPublication: vi.fn(),
    setPublicationVisibility: vi.fn(),
  },
}));

afterEach(() => vi.clearAllMocks());

function publication(overrides: Partial<HighlightPublicationView> = {}): HighlightPublicationView {
  return {
    id: 'publication-1',
    jobId: 'job-1',
    clipId: 'clip-1',
    renditionId: 'rendition-1',
    accountId: 'account-1',
    channelTitle: 'My channel',
    aspect: HighlightRenditionAspect.PORTRAIT,
    status: HighlightPublicationStatus.FAILED,
    visibility: HighlightVisibility.PRIVATE,
    madeForKids: false,
    paidPromotion: false,
    syntheticMedia: false,
    videoId: null,
    videoIdRemoved: false,
    isAutomatic: false,
    progressPercent: 0,
    errorCode: null,
    nextAttemptAt: null,
    createdAt: '2026-11-29T10:00:00.000Z',
    publishedAt: null,
    publishAt: null,
    ...overrides,
  };
}

function mount(row: HighlightPublicationView): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const Wrapper = createHighlightWrapper(client);
  render(
    <Wrapper>
      <ul>
        <HighlightPublicationRow publication={row} allowNewWork />
      </ul>
    </Wrapper>,
  );
  return client;
}

const retryButton = (): HTMLElement | null =>
  screen.queryByRole('button', { name: englishT('highlights.publication.retry') });
const cancelButton = (): HTMLElement | null =>
  screen.queryByRole('button', { name: englishT('highlights.publication.cancel') });

describe('HighlightPublicationRow retry', () => {
  it.each([HighlightPublicationStatus.FAILED, HighlightPublicationStatus.OUTCOME_UNKNOWN])(
    'offers to retry a %s upload YouTube has no video for',
    (status) => {
      mount(publication({ status }));
      expect(retryButton()).toBeInTheDocument();
    },
  );

  it.each([HighlightPublicationStatus.FAILED, HighlightPublicationStatus.OUTCOME_UNKNOWN])(
    'never offers to retry a %s upload that already has a video on YouTube',
    (status) => {
      mount(publication({ status, videoId: 'abcdefghijk' }));
      expect(retryButton()).not.toBeInTheDocument();
    },
  );
});

const automatic = (visibility: HighlightVisibility): string =>
  englishT('highlights.publication.automaticVisibility', {
    visibility: englishT(`highlights.visibility.${visibility}`),
  });

describe('HighlightPublicationRow visibility', () => {
  const visibilityPicker = (): HTMLElement | null =>
    screen.queryByRole('combobox', {
      name: englishT('highlights.publication.changeVisibility'),
    });

  it('lets the visibility of a waiting upload made by hand change', () => {
    mount(publication({ status: HighlightPublicationStatus.QUEUED }));
    expect(visibilityPicker()).toBeInTheDocument();
    expect(screen.queryByText(automatic(HighlightVisibility.PRIVATE))).not.toBeInTheDocument();
  });

  it.each(Object.values(HighlightVisibility))(
    'says an automatic upload is %s and offers no change',
    (visibility) => {
      mount(
        publication({ status: HighlightPublicationStatus.QUEUED, isAutomatic: true, visibility }),
      );
      expect(visibilityPicker()).not.toBeInTheDocument();
      expect(screen.getByText(automatic(visibility))).toBeInTheDocument();
    },
  );
});

describe('HighlightPublicationRow cancel', () => {
  it('offers to cancel an upload that is still sending', () => {
    mount(publication({ status: HighlightPublicationStatus.UPLOADING, progressPercent: 99 }));
    expect(cancelButton()).toBeInTheDocument();
  });

  it.each([HighlightPublicationStatus.UPLOADING, HighlightPublicationStatus.QUEUED])(
    'offers no cancel for a %s upload whose last part is already sent',
    (status) => {
      mount(publication({ status, progressPercent: 100 }));
      expect(cancelButton()).not.toBeInTheDocument();
    },
  );

  it('reloads the clips when the server refuses the cancel as too late', async () => {
    vi.mocked(highlightRepository.cancelPublication).mockRejectedValue(
      Object.assign(new Error('conflict'), {
        status: 409,
        code: HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
      }),
    );
    const client = mount(
      publication({ status: HighlightPublicationStatus.UPLOADING, progressPercent: 99 }),
    );
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await userEvent.click(cancelButton()!);

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: queryKeys.highlights.clips('job-1'),
      }),
    );
  });
});

// YouTube allows 30 days without a refresh, so ClawAI may have deleted the video's link.
describe('an upload whose saved video link was deleted', () => {
  it('says so, shows no link or visibility, and offers no second upload', () => {
    mount(publication({ videoIdRemoved: true, visibility: HighlightVisibility.PRIVATE }));

    expect(screen.getByText(/ClawAI deleted its saved link to this video/u)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(englishT('highlights.visibility.PRIVATE'))).not.toBeInTheDocument();
  });
});

describe('an upload set to go public later', () => {
  const later = (): string => new Date(Date.now() + 86_400_000).toISOString();
  const scheduledFor = /^Scheduled for /u;

  it('shows the time and calls an uploaded video scheduled, not published', () => {
    mount(publication({ status: HighlightPublicationStatus.PUBLISHED, publishAt: later() }));

    expect(screen.getByText(scheduledFor)).toBeInTheDocument();
    expect(screen.getByText('Scheduled')).toBeInTheDocument();
  });

  it('says that a private choice pauses the schedule while it can still change', () => {
    mount(
      publication({
        status: HighlightPublicationStatus.QUEUED,
        visibility: HighlightVisibility.PUBLIC,
        publishAt: later(),
      }),
    );

    expect(
      screen.getByText(englishT('highlights.publication.pauseScheduleHint')),
    ).toBeInTheDocument();
  });

  it.each([
    ['its time has passed', HighlightPublicationStatus.PUBLISHED, '2020-01-01T00:00:00.000Z'],
    ['it failed', HighlightPublicationStatus.FAILED, '2999-01-01T00:00:00.000Z'],
    ['it was cancelled', HighlightPublicationStatus.CANCELLED, '2999-01-01T00:00:00.000Z'],
  ])('shows no time once %s', (_reason, status, publishAt) => {
    mount(publication({ status, publishAt }));

    expect(screen.queryByText(scheduledFor)).not.toBeInTheDocument();
  });

  it('shows no time for a paused schedule, which the server sends without one', () => {
    mount(publication({ status: HighlightPublicationStatus.QUEUED, publishAt: null }));

    expect(screen.queryByText(scheduledFor)).not.toBeInTheDocument();
    expect(
      screen.queryByText(englishT('highlights.publication.pauseScheduleHint')),
    ).not.toBeInTheDocument();
  });
});
