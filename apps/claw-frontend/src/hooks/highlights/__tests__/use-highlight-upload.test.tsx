import {
  HighlightErrorCode,
  HighlightUploadStatus,
  HighlightYoutubeAvailability,
  type HighlightProbeResponse,
  type HighlightUploadView,
} from '@claw/shared-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HIGHLIGHT_UPLOAD_SESSION_KEY } from '@/constants/highlight-upload.constants';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import { useHighlightUpload } from '@/hooks/highlights/use-highlight-upload';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';
import { isHighlightUploadRefusal } from '@/utilities/highlight-upload.utility';

vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: {
    createUpload: vi.fn(),
    sendUploadChunk: vi.fn(),
    completeUpload: vi.fn(),
    getUpload: vi.fn(),
    cancelUpload: vi.fn(),
  },
}));
// A retry waits in real time otherwise.
vi.mock('@/utilities/chunked-upload.utility', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sleep: () => Promise.resolve(),
}));

const repo = vi.mocked(highlightRepository);

const source: HighlightProbeResponse = {
  probeToken: 'token-1',
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  platform: 'UPLOAD',
  watchUrl: '',
  title: null,
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
};

function view(overrides: Partial<HighlightUploadView> = {}): HighlightUploadView {
  return {
    id: 'up1',
    status: HighlightUploadStatus.UPLOADING,
    sizeBytes: 10,
    chunkBytes: 4,
    totalChunks: 3,
    receivedChunks: [],
    errorCode: null,
    source: null,
    expiresAt: '2026-12-02T12:00:00.000Z',
    ...overrides,
  };
}

const created = { ...view(), maxSourceSeconds: 1800, maxUploadBytes: 1000 };

function file(name = 'holiday.mp4', size = 10): File {
  return new File([new Uint8Array(size)], name, { type: 'video/mp4' });
}

function mount(max: number | null = 1000) {
  return renderHook(() =>
    useHighlightUpload({ configuredMaxBytes: max, configuredMaxSeconds: 1800, t: englishT }),
  );
}

function refusal(code: string): Error & { code: string } {
  return Object.assign(new Error('refused'), { code });
}

beforeEach(() => {
  window.sessionStorage.clear();
  repo.createUpload.mockResolvedValue(created);
  repo.sendUploadChunk.mockResolvedValue(view());
  repo.completeUpload.mockResolvedValue(view({ status: HighlightUploadStatus.VALIDATING }));
  repo.getUpload.mockResolvedValue(view({ status: HighlightUploadStatus.READY, source }));
  repo.cancelUpload.mockResolvedValue(undefined);
});

afterEach(() => vi.clearAllMocks());

describe('useHighlightUpload', () => {
  it("sends the file in the server's parts, completes, waits for the check and offers the source", async () => {
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));

    expect(repo.createUpload).toHaveBeenCalledWith(
      { sizeBytes: 10, extension: 'mp4' },
      expect.anything(),
    );
    const sent = repo.sendUploadChunk.mock.calls.map(([, index, blob]) => [
      index,
      (blob as Blob).size,
    ]);
    expect(sent).toEqual([
      [0, 4],
      [1, 4],
      [2, 2],
    ]);
    expect(repo.completeUpload).toHaveBeenCalledTimes(1);
    expect(result.current.probe).toEqual(source);
    // The file name stays in the browser: no repository call carries it.
    expect(JSON.stringify(repo.createUpload.mock.calls)).not.toContain('holiday');
    expect(result.current.fileName).toBe('holiday.mp4');
    expect(window.sessionStorage.getItem(HIGHLIGHT_UPLOAD_SESSION_KEY)).toBe('up1');
  });

  it('refuses a wrong extension and a file above the cap before asking the server', () => {
    const { result } = mount(5);
    act(() => result.current.choose(file('notes.txt')));
    expect(result.current.phase).toBe(HighlightUploadPhase.FAILED);
    expect(result.current.error).toBe(englishT('highlights.upload.errors.wrongType'));
    act(() => result.current.choose(file('big.mp4', 10)));
    expect(result.current.error).toContain('The largest file allowed');
    expect(result.current.error).toContain('This file is 1 KB.');
    expect(result.current.canRetry).toBe(false);
    expect(repo.createUpload).not.toHaveBeenCalled();
  });

  it('resumes: a retry sends only the parts the server does not hold', async () => {
    repo.sendUploadChunk
      .mockResolvedValueOnce(view())
      .mockRejectedValue(new Error('Network Error'));
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
    expect(result.current.canRetry).toBe(true);
    expect(result.current.error).toBe(englishT('highlights.upload.errors.connection'));
    // A part is tried four times before the upload stops.
    expect(repo.sendUploadChunk).toHaveBeenCalledTimes(1 + 4);

    repo.sendUploadChunk.mockReset().mockResolvedValue(view());
    repo.getUpload.mockResolvedValueOnce(view({ receivedChunks: [0] }));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
    expect(repo.createUpload).toHaveBeenCalledTimes(1);
    expect(repo.sendUploadChunk.mock.calls.map(([, index]) => index)).toEqual([1, 2]);
  });

  it('does not ask again for a part the server refused', async () => {
    repo.sendUploadChunk.mockRejectedValue(refusal(HighlightErrorCode.HIGHLIGHT_INVALID_STATE));
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
    expect(repo.sendUploadChunk).toHaveBeenCalledTimes(1);
  });

  it.each([
    [HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED, 'highlights.upload.errors.unsupported'],
    [HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO, 'highlights.upload.errors.unsupported'],
    [HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE, 'highlights.upload.errors.unreadable'],
    [HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE, 'highlights.upload.errors.tooLarge'],
  ])(
    'shows a refusal by the check (%s) as a sentence about a file, with no retry',
    async (code, key) => {
      repo.getUpload.mockResolvedValue(
        view({ status: HighlightUploadStatus.REJECTED, errorCode: code }),
      );
      const { result } = mount();
      act(() => result.current.choose(file()));
      await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
      expect(result.current.error).toBe(englishT(key));
      expect(result.current.probe).toBeNull();
      expect(result.current.canRetry).toBe(false);
      expect(window.sessionStorage.getItem(HIGHLIGHT_UPLOAD_SESSION_KEY)).toBeNull();
    },
  );

  it("names the plan's length when the video is too long", async () => {
    repo.getUpload.mockResolvedValue(
      view({
        status: HighlightUploadStatus.REJECTED,
        errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
      }),
    );
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
    expect(result.current.error).toContain('30 minutes');
  });

  it.each([
    [HighlightErrorCode.HIGHLIGHT_DAILY_UPLOAD_LIMIT, 'highlights.errors.dailyUploadLimit'],
    [HighlightErrorCode.HIGHLIGHT_UPLOAD_SPACE_LIMIT, 'highlights.errors.uploadSpaceLimit'],
    [HighlightErrorCode.HIGHLIGHT_FILE_SOURCE_DISABLED, 'highlights.errors.fileSourceDisabled'],
    [
      HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED,
      'highlights.errors.youtubeDownloadDisabled',
    ],
    [HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT, 'highlights.upload.errors.busy'],
    [HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE, 'highlights.errors.capacity'],
  ])('shows the refusal of create (%s) by its code', async (code, key) => {
    repo.createUpload.mockRejectedValue(refusal(code));
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
    expect(result.current.error).toBe(englishT(key));
  });

  it.each([
    [HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED, 'highlights.errors.uploadInfected', false],
    [
      HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
      'highlights.errors.uploadScanUnavailable',
      true,
    ],
  ])(
    'shows the result of the isolated safety check (%s) by its code, and calls only an infection a refusal for good',
    async (code, key, retry) => {
      repo.getUpload.mockResolvedValue(
        view({ status: HighlightUploadStatus.REJECTED, errorCode: code }),
      );
      const { result } = mount();
      act(() => result.current.choose(file()));
      await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
      expect(result.current.error).toBe(englishT(key));
      // A file that did not pass is refused for good; an unavailable scanner says nothing about the file.
      expect(isHighlightUploadRefusal(code)).toBe(!retry);
    },
  );

  it('waits for the safety check while the server still says VALIDATING, then follows its verdict', async () => {
    repo.getUpload
      .mockResolvedValueOnce(view({ status: HighlightUploadStatus.VALIDATING }))
      .mockResolvedValueOnce(view({ status: HighlightUploadStatus.VALIDATING }))
      .mockResolvedValue(view({ status: HighlightUploadStatus.READY, source }));
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
    expect(repo.getUpload.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(englishT('highlights.upload.checking')).toBe('Checking the file for safety…');
  });

  it('cancels: stops sending, asks the server to drop the upload and forgets it', async () => {
    let release: (value: HighlightUploadView) => void = () => undefined;
    repo.sendUploadChunk.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.UPLOADING));
    act(() => result.current.cancel());
    expect(result.current.phase).toBe(HighlightUploadPhase.IDLE);
    expect(repo.cancelUpload).toHaveBeenCalledWith('up1');
    expect(window.sessionStorage.getItem(HIGHLIGHT_UPLOAD_SESSION_KEY)).toBeNull();
    release(view());
    await act(() => Promise.resolve());
    expect(repo.completeUpload).not.toHaveBeenCalled();
    expect(result.current.phase).toBe(HighlightUploadPhase.IDLE);
  });

  it('shows 0% as soon as the sending starts, before the first part has finished', async () => {
    repo.sendUploadChunk.mockReturnValue(new Promise(() => undefined));
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.UPLOADING));
    expect(result.current.progress).toMatchObject({ percent: 0, bytesUploaded: 0, totalBytes: 10 });
  });

  it('forgets an upload a job was made from, so leaving the page does not cancel it', async () => {
    const { result, unmount } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
    act(() => result.current.markUsed('token-1'));
    expect(window.sessionStorage.getItem(HIGHLIGHT_UPLOAD_SESSION_KEY)).toBeNull();
    unmount();
    expect(repo.cancelUpload).not.toHaveBeenCalled();
  });

  it('still cancels on leaving when the job was made from another source', async () => {
    const { result, unmount } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
    act(() => result.current.markUsed('a-link-token'));
    unmount();
    expect(repo.cancelUpload).toHaveBeenCalledWith('up1');
  });

  it('drops an upload left by an earlier page load, and the running one when it unmounts', async () => {
    window.sessionStorage.setItem(HIGHLIGHT_UPLOAD_SESSION_KEY, 'old-upload');
    const { result, unmount } = mount();
    expect(repo.cancelUpload).toHaveBeenCalledWith('old-upload');
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
    unmount();
    expect(repo.cancelUpload).toHaveBeenCalledWith('up1');
  });

  it('starts afresh when the server no longer knows the upload', async () => {
    repo.sendUploadChunk
      .mockResolvedValueOnce(view())
      .mockRejectedValueOnce(refusal(HighlightErrorCode.HIGHLIGHT_NOT_FOUND));
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
    repo.sendUploadChunk.mockResolvedValue(view());
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
    expect(repo.createUpload).toHaveBeenCalledTimes(2);
  });

  it('chooses another file after reset', async () => {
    const { result } = mount();
    act(() => result.current.choose(file()));
    await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
    act(() => result.current.reset());
    expect(result.current.phase).toBe(HighlightUploadPhase.IDLE);
    expect(result.current.probe).toBeNull();
    expect(result.current.fileName).toBeNull();
    expect(repo.cancelUpload).toHaveBeenCalledWith('up1');
  });

  it('renews the source token before it ends, and says so when the file is gone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const soon = { ...source, expiresAt: new Date(Date.now() + 70_000).toISOString() };
      repo.getUpload.mockResolvedValueOnce(
        view({ status: HighlightUploadStatus.READY, source: soon }),
      );
      const { result } = mount();
      act(() => result.current.choose(file()));
      await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.READY));
      const fresh = { ...source, probeToken: 'token-2' };
      repo.getUpload.mockResolvedValueOnce(
        view({ status: HighlightUploadStatus.READY, source: fresh }),
      );
      await act(() => vi.advanceTimersByTimeAsync(15_000));
      await waitFor(() => expect(result.current.probe?.probeToken).toBe('token-2'));

      repo.getUpload.mockResolvedValueOnce(view({ status: HighlightUploadStatus.EXPIRED }));
      await act(() => vi.advanceTimersByTimeAsync(700_000));
      await waitFor(() => expect(result.current.phase).toBe(HighlightUploadPhase.FAILED));
      expect(result.current.probe).toBeNull();
      expect(result.current.error).toBe(englishT('highlights.upload.errors.expired'));
    } finally {
      vi.useRealTimers();
    }
  });
});

// A failed job's file is the job's, not this page's: Retry reuses it and must never drop it.
describe('an upload kept from a failed job', () => {
  const kept = view({ id: 'up-kept', status: HighlightUploadStatus.READY, source });
  const mountKept = () => {
    const hook = renderHook(() =>
      useHighlightUpload({ configuredMaxBytes: null, configuredMaxSeconds: null, t: englishT }),
    );
    act(() => hook.result.current.adopt(kept));
    return hook;
  };

  it('is ready at once without sending anything', () => {
    const { result } = mountKept();
    expect(result.current.phase).toBe(HighlightUploadPhase.READY);
    expect(result.current.probe).toEqual(source);
    expect(repo.createUpload).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(HIGHLIGHT_UPLOAD_SESSION_KEY)).toBeNull();
  });

  it('is never cancelled when the page is left or another file is chosen', () => {
    const first = mountKept();
    first.unmount();
    const second = mountKept();
    act(() => second.result.current.reset());
    expect(repo.cancelUpload).not.toHaveBeenCalled();
    expect(second.result.current.probe).toBeNull();
  });
});
