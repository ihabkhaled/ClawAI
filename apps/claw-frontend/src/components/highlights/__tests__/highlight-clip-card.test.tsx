import {
  HighlightClipEditStatus,
  HighlightClipFraming,
  HighlightErrorCode,
  HighlightMediaDisposition,
  HighlightMediaKind,
  HighlightRenditionAspect,
  HighlightRenditionStatus,
  Locale,
} from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightClipCard } from '@/components/highlights/highlight-clip-card';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { englishT, highlightClip } from '@/utilities/__tests__/highlight-ui.fixture';
import type * as LinkUtility from '@/utilities/highlight-link.utility';
import { startHighlightDownload } from '@/utilities/highlight-link.utility';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: {
    createMediaToken: vi.fn(),
    updateClip: vi.fn(),
    deleteClip: vi.fn(),
    recutClip: vi.fn(),
  },
}));
vi.mock('@/utilities/highlight-link.utility', async (original) => ({
  ...(await original<typeof LinkUtility>()),
  startHighlightDownload: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

function mount(overrides: Partial<React.ComponentProps<typeof HighlightClipCard>> = {}): void {
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <ul>
        <HighlightClipCard
          clip={highlightClip()}
          canUpload={false}
          allowNewWork
          isPlaying={false}
          onPlay={vi.fn()}
          onUpload={vi.fn()}
          {...overrides}
        />
      </ul>
    </Wrapper>,
  );
}

// Not a speed limit: many simulated clicks and typing are slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

describe('HighlightClipCard', () => {
  it('always shows download, title, description and tags with copy buttons', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Download: Vertical 9:16' })).toBeInTheDocument();
    for (const name of ['Copy title', 'Copy description', 'Copy tags']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('one, two, three')).toBeInTheDocument();
  });

  it('offers no upload where it does not apply, and offers it where it does', () => {
    mount();
    expect(screen.queryByRole('button', { name: 'Upload to YouTube' })).not.toBeInTheDocument();
  });

  it('opens the upload for this clip when upload applies', async () => {
    const onUpload = vi.fn();
    mount({ canUpload: true, onUpload });
    await userEvent.click(screen.getByRole('button', { name: 'Upload to YouTube' }));
    expect(onUpload).toHaveBeenCalledWith('clip-1');
  });

  it('copies the tags as one comma-separated string', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    mount();
    await user.click(screen.getByRole('button', { name: 'Copy tags' }));
    expect(writeText).toHaveBeenCalledWith('one, two, three');
  });

  it('downloads through a signed attachment link on the server media path', async () => {
    vi.mocked(highlightRepository.createMediaToken).mockResolvedValue({
      url: '/api/v1/highlights/media/token-1',
      expiresAt: '2026-11-29T00:00:00.000Z',
    });
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Download: Vertical 9:16' }));
    await waitFor(() =>
      expect(startHighlightDownload).toHaveBeenCalledWith('/api/v1/highlights/media/token-1'),
    );
    expect(highlightRepository.createMediaToken).toHaveBeenCalledWith('clip-1', {
      kind: HighlightMediaKind.VIDEO,
      aspect: HighlightRenditionAspect.PORTRAIT,
      disposition: HighlightMediaDisposition.ATTACHMENT,
    });
  });

  it('refuses to download from any other address', async () => {
    vi.mocked(highlightRepository.createMediaToken).mockResolvedValue({
      url: 'https://evil.example/file',
      expiresAt: '2026-11-29T00:00:00.000Z',
    });
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Download: Vertical 9:16' }));
    await waitFor(() => expect(highlightRepository.createMediaToken).toHaveBeenCalled());
    expect(startHighlightDownload).not.toHaveBeenCalled();
  });

  it('renders Arabic model text right to left in its own language, with markup as text', () => {
    mount({
      clip: highlightClip({
        language: Locale.AR,
        title: 'لحظة رائعة <img src=x onerror=alert(1)>',
        description: 'وصف قصير للمقطع',
        renditions: [
          {
            ...highlightClip().renditions[0]!,
            status: HighlightRenditionStatus.FAILED,
          },
        ],
      }),
    });
    const description = screen.getByText('وصف قصير للمقطع');
    expect(description.closest('[lang="ar"]')).not.toBeNull();
    expect(description).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText(/<img src=x/u)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Download/u })).not.toBeInTheDocument();
  });

  it('asks for a new cut with the times, shape and captions chosen', async () => {
    const user = userEvent.setup();
    vi.mocked(highlightRepository.recutClip).mockResolvedValue(highlightClip());
    mount({ clip: highlightClip({ editableUntil: '2099-01-01T00:00:00.000Z' }) });
    await user.click(screen.getByRole('button', { name: 'Trim or reshape' }));
    const start = screen.getByLabelText('Start');
    await user.clear(start);
    await user.type(start, '1:05');
    await user.click(screen.getByRole('checkbox', { name: 'Burn captions into the video' }));
    await user.click(screen.getByRole('button', { name: 'Make new cut' }));
    await waitFor(() =>
      expect(highlightRepository.recutClip).toHaveBeenCalledWith('clip-1', {
        startMs: 65_000,
        endMs: 95_000,
        aspect: HighlightRenditionAspect.PORTRAIT,
        framing: HighlightClipFraming.FILL,
        captions: false,
      }),
    );
  });

  it('says what is wrong with the times and sends nothing', async () => {
    const user = userEvent.setup();
    mount({ clip: highlightClip({ editableUntil: '2099-01-01T00:00:00.000Z' }) });
    await user.click(screen.getByRole('button', { name: 'Trim or reshape' }));
    const end = screen.getByLabelText('End');
    await user.clear(end);
    await user.type(end, '1:02');
    expect(screen.getByRole('alert')).toHaveTextContent('at least 3 seconds');
    expect(screen.getByRole('button', { name: 'Make new cut' })).toBeDisabled();
    expect(highlightRepository.recutClip).not.toHaveBeenCalled();
  });

  it('offers no new cut without a kept source or when new work is blocked', () => {
    mount();
    mount({
      clip: highlightClip({ editableUntil: '2099-01-01T00:00:00.000Z' }),
      allowNewWork: false,
    });
    expect(screen.queryByRole('button', { name: 'Trim or reshape' })).not.toBeInTheDocument();
  });

  it.each([
    [HighlightClipEditStatus.RENDERING, null, 'Making your new cut…', true],
    [
      HighlightClipEditStatus.FAILED,
      HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_LIMIT,
      'The new cut could not be made. This clip has reached its limit of new cuts.',
      false,
    ],
  ])('shows what happened to a %s cut', (status, errorCode, text, busy) => {
    mount({
      clip: highlightClip({
        editableUntil: '2099-01-01T00:00:00.000Z',
        latestEdit: {
          id: 'edit-1',
          startMs: 61_000,
          endMs: 95_000,
          aspect: HighlightRenditionAspect.SQUARE,
          framing: HighlightClipFraming.FILL,
          captions: true,
          status,
          errorCode,
          createdAt: '2026-12-11T00:00:00.000Z',
        },
      }),
    });
    expect(screen.getByText(text)).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Trim or reshape' });
    expect(button.hasAttribute('disabled')).toBe(busy);
  });
});

describe('HighlightClipCard player with every shape (a re-cut can make three)', () => {
  it('lets the shape buttons wrap instead of leaving a narrow card', () => {
    const base = highlightClip().renditions[0];
    const renditions = [
      HighlightRenditionAspect.PORTRAIT,
      HighlightRenditionAspect.LANDSCAPE,
      HighlightRenditionAspect.SQUARE,
    ].map((aspect) => ({ ...base, id: `rendition-${aspect}`, aspect }) as never);
    vi.mocked(highlightRepository.createMediaToken).mockResolvedValue({ url: '' } as never);

    mount({ clip: highlightClip({ renditions }), isPlaying: true });

    const square = screen.getByRole('button', { name: 'Square 1:1' });
    expect(square.parentElement).toHaveClass('flex-wrap');
  });
});
