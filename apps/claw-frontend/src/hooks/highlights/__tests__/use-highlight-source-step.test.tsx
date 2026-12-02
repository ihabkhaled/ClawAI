import { HighlightErrorCode, HighlightYoutubeAvailability } from '@claw/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightSourceTab, HighlightUploadPhase } from '@/enums/highlight.enum';
import { useHighlightSourceStep } from '@/hooks/highlights/use-highlight-source-step';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

import { createHighlightWrapper } from './highlight-query-wrapper';

vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: {
    probeSource: vi.fn(),
    cancelUpload: vi.fn(() => Promise.resolve()),
    createUpload: vi.fn(),
  },
}));

afterEach(() => vi.clearAllMocks());

const LINK = 'https://www.youtube.com/watch?v=abc';
const probe = {
  probeToken: 't',
  expiresAt: '2026-12-02T12:00:00.000Z',
  platform: 'YOUTUBE',
  watchUrl: LINK,
  title: 'x',
  durationMs: 1000,
  width: null,
  height: null,
  youtubeUpload: HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE,
};

function mount(limits: Parameters<typeof useHighlightSourceStep>[3] = {}) {
  return renderHook(() => useHighlightSourceStep(LINK, vi.fn(), englishT, limits), {
    wrapper: createHighlightWrapper(),
  });
}

describe('useHighlightSourceStep with a file source', () => {
  it.each([
    HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
  ])(
    'offers the upload when the link check fails with %s, and the button switches tab',
    async (code) => {
      vi.mocked(highlightRepository.probeSource).mockRejectedValue(
        Object.assign(new Error('x'), { code }),
      );
      const { result } = mount();
      expect(result.current.tab).toBe(HighlightSourceTab.LINK);
      expect(result.current.canUploadInstead).toBe(false);
      act(() => result.current.check());
      await waitFor(() => expect(result.current.canUploadInstead).toBe(true));
      act(() => result.current.uploadInstead());
      expect(result.current.tab).toBe(HighlightSourceTab.FILE);
      // The failed link does not count on the file tab.
      expect(result.current.probe).toBeNull();
      expect(result.current.error).toBeNull();
    },
  );

  it.each([
    HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
    HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_GEO_BLOCKED,
  ])('does not offer it for %s: another file would not change that', async (code) => {
    vi.mocked(highlightRepository.probeSource).mockRejectedValue(
      Object.assign(new Error('x'), { code }),
    );
    const { result } = mount();
    act(() => result.current.check());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.canUploadInstead).toBe(false);
  });

  it('offers nothing and stays on the link while file uploads are switched off', async () => {
    vi.mocked(highlightRepository.probeSource).mockRejectedValue(
      Object.assign(new Error('x'), { code: HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED }),
    );
    const { result } = mount({ fileSourceEnabled: false });
    expect(result.current.fileSourceAvailable).toBe(false);
    act(() => result.current.check());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.canUploadInstead).toBe(false);
    act(() => result.current.setTab(HighlightSourceTab.FILE));
    expect(result.current.tab).toBe(HighlightSourceTab.LINK);
  });

  it('answers with the link check on the link tab and the checked file on the file tab', async () => {
    vi.mocked(highlightRepository.probeSource).mockResolvedValue(probe);
    const { result } = mount({ maxUploadBytes: 1000, maxSourceSeconds: 600 });
    act(() => result.current.check());
    await waitFor(() => expect(result.current.probe).toEqual(probe));
    act(() => result.current.setTab(HighlightSourceTab.FILE));
    expect(result.current.probe).toBeNull();
    expect(result.current.upload.phase).toBe(HighlightUploadPhase.IDLE);
    expect(result.current.upload.maxUploadBytes).toBe(1000);
    expect(result.current.upload.maxSourceSeconds).toBe(600);
    act(() => result.current.setTab(HighlightSourceTab.LINK));
    expect(result.current.probe).toEqual(probe);
  });
});
