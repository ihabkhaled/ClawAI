import {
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
  highlightRepository: { createMediaToken: vi.fn(), updateClip: vi.fn(), deleteClip: vi.fn() },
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
});
