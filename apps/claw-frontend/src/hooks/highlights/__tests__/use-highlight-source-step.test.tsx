import { HighlightErrorCode, HighlightYoutubeAvailability } from '@claw/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightSourceTab, HighlightUploadPhase } from '@/enums/highlight.enum';
import { useHighlightSourceStep } from '@/hooks/highlights/use-highlight-source-step';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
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

describe('useHighlightSourceStep.pickVideo (ADR-260)', () => {
  const PICKED = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';

  /** The hook with the address held in state, as the wizard form holds it. */
  function mountStateful() {
    return renderHook(
      () => {
        const [url, setUrl] = useState('');
        const step = useHighlightSourceStep(
          url,
          ({ url: next }) => setUrl(next ?? ''),
          englishT,
          {},
        );
        return { url, step };
      },
      { wrapper: createHighlightWrapper() },
    );
  }

  it('fills the link field and runs the normal link check on exactly that address', async () => {
    vi.mocked(highlightRepository.probeSource).mockResolvedValue({ ...probe, watchUrl: PICKED });
    const { result } = mountStateful();

    act(() => result.current.step.pickVideo(PICKED));

    expect(result.current.url).toBe(PICKED);
    await waitFor(() => expect(result.current.step.probe?.watchUrl).toBe(PICKED));
    expect(highlightRepository.probeSource).toHaveBeenCalledTimes(1);
    expect(highlightRepository.probeSource).toHaveBeenCalledWith({ url: PICKED });
  });

  it('puts the user back on the link tab, with nothing of the file tab kept', async () => {
    vi.mocked(highlightRepository.probeSource).mockResolvedValue({ ...probe, watchUrl: PICKED });
    const { result } = mountStateful();
    act(() => result.current.step.setTab(HighlightSourceTab.FILE));

    act(() => result.current.step.pickVideo(PICKED));

    expect(result.current.step.tab).toBe(HighlightSourceTab.LINK);
  });

  it('keeps the existing Upload the file instead path when YouTube blocks our server', async () => {
    vi.mocked(highlightRepository.probeSource).mockRejectedValue(
      Object.assign(new Error('x'), { code: HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED }),
    );
    const { result } = mountStateful();

    act(() => result.current.step.pickVideo(PICKED));

    await waitFor(() => expect(result.current.step.canUploadInstead).toBe(true));
    act(() => result.current.step.uploadInstead());
    expect(result.current.step.tab).toBe(HighlightSourceTab.FILE);
  });
});

// Found in the browser: "Choose another file" cleared the upload and jumped to the link tab.
describe('the tab after an upload is cleared', () => {
  it('stays on the file tab', () => {
    useHighlightUploadStore.getState().patch({ phase: HighlightUploadPhase.FAILED });
    const { result } = mount();
    expect(result.current.tab).toBe(HighlightSourceTab.FILE);
    act(() => useHighlightUploadStore.getState().clear());
    expect(result.current.tab).toBe(HighlightSourceTab.FILE);
  });
});

describe('useHighlightSourceStep when the check gets no answer', () => {
  it('says the check did not finish, not that the link is wrong', async () => {
    vi.mocked(highlightRepository.probeSource).mockRejectedValue(new Error('timeout'));
    const { result } = mount();
    act(() => result.current.check());
    await waitFor(() =>
      expect(result.current.error).toBe(englishT('highlights.errors.checkNotFinished')),
    );
  });
});
