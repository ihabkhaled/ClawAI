import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import React from 'react';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { MAX_ATTACHMENTS_PER_MESSAGE } from '@/constants/composer-attachment.constants';
import { ComposerAttachmentState } from '@/enums/composer-attachment-state.enum';
import { useComposerAttachments } from '@/hooks/files/use-composer-attachments';
import { ApiClientError } from '@/services/shared/api-client';
import { showToast } from '@/utilities';

const mockUpload = vi.fn();
let mockProgress: unknown = null;

// `useChunkedUpload` owns the single shared `progress`/`isUploading` state the
// composer renders from; this test exercises the REAL `useComposerAttachments`
// wiring around a controllable mock of it, so it can assert what a peer agent
// asked to verify directly: does `isUploading` (and therefore the send-guard
// in useMessageComposerState) actually return to false once an upload
// settles, success or failure alike — it must, or every later send in the
// same thread would be refused forever.
vi.mock('@/hooks/files/use-chunked-upload', () => ({
  useChunkedUpload: () => ({
    upload: (...args: unknown[]) => mockUpload(...args),
    get progress() {
      return mockProgress;
    },
    isUploading: false,
    error: null,
  }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));
vi.mock('@/utilities', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  showToast: { success: vi.fn(), error: vi.fn(), apiError: vi.fn() },
}));

function makeWrapper(): (props: { children: ReactNode }) => ReactElement {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

// The hook updates the selected list through a functional state update, so
// the sink applies updaters exactly like React's setState does.
function stateSink(initial: string[]): {
  onChange: Mock<React.Dispatch<React.SetStateAction<string[]>>>;
  value: () => string[];
} {
  let current = initial;
  const onChange = vi.fn<React.Dispatch<React.SetStateAction<string[]>>>((next) => {
    current = typeof next === 'function' ? next(current) : next;
  });
  return { onChange, value: () => current };
}

function pngFile(name = 'photo.png'): File {
  return new File([new Uint8Array(10)], name, { type: 'image/png' });
}

describe('useComposerAttachments', () => {
  beforeEach(() => {
    mockUpload.mockReset();
    mockProgress = null;
  });

  it('isUploading returns to false once a successful upload settles', async () => {
    mockUpload.mockResolvedValue('file-1');
    const sink = stateSink([]);
    const onChange = sink.onChange;
    const { result } = renderHook(
      () => useComposerAttachments({ selectedFileIds: [], onChange, disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile()]);
    });
    expect(result.current.isUploading).toBe(true);

    await waitFor(() => {
      expect(result.current.isUploading).toBe(false);
    });
    expect(result.current.pendingCount).toBe(0);
    expect(sink.value()).toEqual(['file-1']);
  });

  it('isUploading ALSO returns to false when the upload fails — not stuck forever', async () => {
    mockUpload.mockRejectedValue(new Error('network error'));
    const sink = stateSink([]);
    const onChange = sink.onChange;
    const { result } = renderHook(
      () => useComposerAttachments({ selectedFileIds: [], onChange, disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile()]);
    });
    expect(result.current.isUploading).toBe(true);

    await waitFor(() => {
      expect(result.current.isUploading).toBe(false);
    });
    expect(result.current.pendingCount).toBe(0);
    // A failed upload must never leave the attachment silently attached.
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a second ingestFiles call after the first settled starts clean, not refused', async () => {
    mockUpload.mockResolvedValueOnce('file-1').mockResolvedValueOnce('file-2');
    const sink = stateSink([]);
    const onChange = sink.onChange;
    const { result, rerender } = renderHook(
      (props: { selectedFileIds: string[] }) =>
        useComposerAttachments({
          selectedFileIds: props.selectedFileIds,
          onChange,
          disabled: false,
        }),
      { wrapper: makeWrapper(), initialProps: { selectedFileIds: [] as string[] } },
    );

    act(() => {
      result.current.ingestFiles([pngFile('one.png')]);
    });
    await waitFor(() => {
      expect(result.current.isUploading).toBe(false);
    });

    rerender({ selectedFileIds: ['file-1'] });

    act(() => {
      result.current.ingestFiles([pngFile('two.png')]);
    });
    expect(result.current.isUploading).toBe(true);
    await waitFor(() => {
      expect(result.current.isUploading).toBe(false);
    });
    expect(sink.value()).toEqual(['file-1', 'file-2']);
  });

  it('tracks each file: Uploading, then Uploaded with its id', async () => {
    mockUpload.mockResolvedValue('file-7');
    const { result } = renderHook(
      () =>
        useComposerAttachments({
          selectedFileIds: [],
          onChange: stateSink([]).onChange,
          disabled: false,
        }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('shot.png')]);
    });
    expect(result.current.uploads).toEqual([
      expect.objectContaining({
        filename: 'shot.png',
        state: ComposerAttachmentState.Uploading,
        fileId: null,
      }),
    ]);

    await waitFor(() => {
      expect(result.current.uploads[0]).toEqual(
        expect.objectContaining({ state: ComposerAttachmentState.Uploaded, fileId: 'file-7' }),
      );
    });
  });

  it('keeps a failed upload as a Failed entry WITH its reason until dismissed', async () => {
    mockUpload.mockRejectedValue(new Error('network error'));
    const { result } = renderHook(
      () =>
        useComposerAttachments({
          selectedFileIds: [],
          onChange: stateSink([]).onChange,
          disabled: false,
        }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('shot.png')]);
    });
    await waitFor(() => {
      expect(result.current.uploads[0]).toEqual(
        expect.objectContaining({
          state: ComposerAttachmentState.Failed,
          reason: 'network error',
          fileId: null,
        }),
      );
    });

    const localId = result.current.uploads[0]?.localId ?? '';
    act(() => {
      result.current.dismissUpload(localId);
    });
    expect(result.current.uploads).toEqual([]);
  });

  it.each([
    [
      'a virus verdict',
      'FILE_SECURITY_CHECK_FAILED',
      422,
      'File rejected by security checks: antivirus_scan: Win.Test.EICAR_HDB-1',
      'mediaUi.uploadRefusal.infected',
    ],
    [
      'an unreachable scanner',
      'ANTIVIRUS_UNAVAILABLE',
      503,
      'The virus scanner is restarting.',
      'files.antivirusUnavailable',
    ],
    [
      'a type that does not match its content',
      'FILE_SECURITY_CHECK_FAILED',
      422,
      'File rejected by security checks: magic_bytes: mime_magic_mismatch: declared image/png',
      'mediaUi.uploadRefusal.unsupportedType',
    ],
    [
      'a mime type the service does not accept',
      'INVALID_MIME_TYPE',
      400,
      'File type application/x-foo is not allowed',
      'mediaUi.uploadRefusal.unsupportedType',
    ],
    [
      'a chunk beyond the declared size',
      'CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE',
      413,
      'The chunks are larger than the size this upload declared',
      'mediaUi.uploadRefusal.chunkedExceedsDeclaredSize',
    ],
    [
      'too many open uploads',
      'CHUNKED_UPLOAD_TOO_MANY_SESSIONS',
      429,
      'Too many uploads are open at once. Finish or cancel one, then try again.',
      'mediaUi.uploadRefusal.chunkedTooManySessions',
    ],
  ])(
    'shows the localized reason for %s, never the server sentence',
    async (_name, code, status, message, key) => {
      // The chip state matches the sentence: an unsupported-type sentence is the Unsupported state.
      const state =
        key === 'mediaUi.uploadRefusal.unsupportedType'
          ? ComposerAttachmentState.Unsupported
          : ComposerAttachmentState.Failed;
      mockUpload.mockRejectedValue(new ApiClientError({ message, status, code }));
      const { result } = renderHook(
        () =>
          useComposerAttachments({
            selectedFileIds: [],
            onChange: stateSink([]).onChange,
            disabled: false,
          }),
        { wrapper: makeWrapper() },
      );

      act(() => {
        result.current.ingestFiles([pngFile('shot.png')]);
      });
      await waitFor(() => {
        expect(result.current.uploads[0]).toEqual(expect.objectContaining({ state, reason: key }));
      });
      expect(result.current.uploads[0]?.reason).not.toContain('EICAR');
    },
  );

  it('never shows the server English for a refusal it has no sentence for (chip and toast)', async () => {
    vi.mocked(showToast.error).mockClear();
    mockUpload.mockRejectedValue(
      new ApiClientError({
        message: 'Quota for tenant acme-internal exceeded',
        status: 400,
        code: 'SOMETHING_NEW',
      }),
    );
    const { result } = renderHook(
      () =>
        useComposerAttachments({
          selectedFileIds: [],
          onChange: stateSink([]).onChange,
          disabled: false,
        }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('shot.png')]);
    });
    await waitFor(() => {
      expect(result.current.uploads[0]).toEqual(
        expect.objectContaining({
          state: ComposerAttachmentState.Failed,
          reason: 'files.fileUploadFailed',
        }),
      );
    });
    expect(JSON.stringify(vi.mocked(showToast.error).mock.calls)).not.toContain('acme-internal');
  });
});

describe('useComposerAttachments — a file the schema refuses before any upload', () => {
  beforeEach(() => {
    mockUpload.mockReset();
    mockProgress = null;
  });

  function mount(): ReturnType<
    typeof renderHook<ReturnType<typeof useComposerAttachments>, unknown>
  > {
    return renderHook(
      () =>
        useComposerAttachments({
          selectedFileIds: [],
          onChange: stateSink([]).onChange,
          disabled: false,
        }),
      { wrapper: makeWrapper() },
    );
  }

  // The chip used to say "Not supported: This file type cannot be attached: File must be at most
  // 50 MB" (an English sentence in every language, and the wrong reason: the type was fine).
  it('says a file over the size limit is too large, in the user language, never "type not supported"', () => {
    vi.mocked(showToast.error).mockClear();
    const { result } = mount();
    const big = new File([new Uint8Array(10)], 'scan.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 60 * 1024 * 1024 });

    act(() => {
      result.current.ingestFiles([big]);
    });

    expect(mockUpload).not.toHaveBeenCalled();
    expect(result.current.uploads[0]).toEqual(
      expect.objectContaining({
        state: ComposerAttachmentState.Failed,
        reason: 'mediaUi.attachmentState.tooLargeReason',
      }),
    );
    const shown = JSON.stringify(vi.mocked(showToast.error).mock.calls);
    expect(shown).toContain('mediaUi.attachmentState.tooLargeReason');
    expect(shown).not.toContain('50 MB');
  });

  it('says an empty file is empty, not unsupported', () => {
    const { result } = mount();
    act(() => {
      result.current.ingestFiles([new File([], 'blank.txt', { type: 'text/plain' })]);
    });
    expect(result.current.uploads[0]).toEqual(
      expect.objectContaining({
        state: ComposerAttachmentState.Failed,
        reason: 'mediaUi.attachmentState.emptyReason',
      }),
    );
  });
});

describe('useComposerAttachments — cap, concurrency and tiles', () => {
  beforeEach(() => {
    mockUpload.mockReset();
    mockProgress = null;
  });

  it('keeps EVERY file when several uploads resolve before a re-render', async () => {
    // Each upload used to append to the selectedFileIds captured when the
    // batch started, so three concurrent files ended with only the last one.
    mockUpload
      .mockResolvedValueOnce('file-1')
      .mockResolvedValueOnce('file-2')
      .mockResolvedValueOnce('file-3');
    const sink = stateSink([]);
    const onChange = sink.onChange;
    const { result } = renderHook(
      () => useComposerAttachments({ selectedFileIds: [], onChange, disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('a.png'), pngFile('b.png'), pngFile('c.png')]);
    });
    await waitFor(() => {
      expect(result.current.isUploading).toBe(false);
    });

    expect(sink.value()).toEqual(['file-1', 'file-2', 'file-3']);
  });

  it(`refuses files past ${String(MAX_ATTACHMENTS_PER_MESSAGE)} with a translated message`, async () => {
    mockUpload.mockImplementation((file: File) => Promise.resolve(`id-${file.name}`));
    const existing = Array.from(
      { length: MAX_ATTACHMENTS_PER_MESSAGE - 1 },
      (_, i) => `f${String(i)}`,
    );
    const sink = stateSink(existing);
    const onChange = sink.onChange;
    const { result } = renderHook(
      () => useComposerAttachments({ selectedFileIds: existing, onChange, disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('one.png'), pngFile('two.png'), pngFile('three.png')]);
    });
    await waitFor(() => {
      expect(result.current.isUploading).toBe(false);
    });

    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(showToast.error).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'chat.attachment.tooMany' }),
    );
    expect(sink.value()).toEqual([...existing, 'id-one.png']);
  });

  it('lists an in-flight upload as a pending tile, then drops it', async () => {
    let resolveUpload: (id: string) => void = () => undefined;
    mockUpload.mockReturnValue(
      new Promise<string>((resolvePromise) => {
        resolveUpload = resolvePromise;
      }),
    );
    const { result } = renderHook(
      () => useComposerAttachments({ selectedFileIds: [], onChange: vi.fn(), disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('shot.png')]);
    });
    expect(result.current.pendingUploads).toEqual([
      expect.objectContaining({
        filename: 'shot.png',
        mimeType: 'image/png',
        sizeBytes: 10,
        file: expect.any(File),
      }),
    ]);

    await act(async () => {
      resolveUpload('file-9');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(result.current.pendingUploads).toEqual([]);
    });
  });

  it('dismissing a file still uploading aborts it: no tile, no failed chip, no toast, not attached', async () => {
    vi.mocked(showToast.apiError).mockClear();
    let seenSignal: AbortSignal | undefined;
    mockUpload.mockImplementation(
      (_file: File, options?: { signal?: AbortSignal }) =>
        new Promise<string>((_resolve, reject) => {
          seenSignal = options?.signal;
          options?.signal?.addEventListener('abort', () => reject(new Error('Upload aborted')));
        }),
    );
    const sink = stateSink([]);
    const { result } = renderHook(
      () =>
        useComposerAttachments({ selectedFileIds: [], onChange: sink.onChange, disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('big.png')]);
    });
    const key = result.current.pendingUploads[0]?.key ?? '';
    expect(key).not.toBe('');

    await act(async () => {
      result.current.dismissUpload(key);
      await Promise.resolve();
    });

    expect(seenSignal?.aborted).toBe(true);
    expect(result.current.pendingUploads).toEqual([]);
    expect(result.current.isUploading).toBe(false);
    await waitFor(() => expect(result.current.uploads).toEqual([]));
    expect(showToast.apiError).not.toHaveBeenCalled();
    expect(sink.value()).toEqual([]);
  });

  it('aborts every upload still in flight when the composer unmounts', () => {
    const signals: AbortSignal[] = [];
    mockUpload.mockImplementation((_file: File, options?: { signal?: AbortSignal }) => {
      if (options?.signal !== undefined) {
        signals.push(options.signal);
      }
      return new Promise<string>(() => undefined);
    });
    const { result, unmount } = renderHook(
      () => useComposerAttachments({ selectedFileIds: [], onChange: vi.fn(), disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.ingestFiles([pngFile('a.png'), pngFile('b.png')]);
    });
    unmount();

    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it('removes one attachment and keeps the rest', () => {
    const sink = stateSink(['a', 'b', 'c']);
    const onChange = sink.onChange;
    const { result } = renderHook(
      () => useComposerAttachments({ selectedFileIds: ['a', 'b', 'c'], onChange, disabled: false }),
      { wrapper: makeWrapper() },
    );

    act(() => {
      result.current.removeAttachment('b');
    });

    expect(sink.value()).toEqual(['a', 'c']);
  });

  it('refuses a send while a failed upload is still in the composer, until it is dismissed', async () => {
    mockUpload.mockRejectedValue(new Error('Network error'));
    const onChange = stateSink([]).onChange;
    const { result } = renderHook(
      () => useComposerAttachments({ selectedFileIds: [], onChange, disabled: false }),
      { wrapper: makeWrapper() },
    );

    expect(result.current.hasFailedUpload).toBe(false);
    act(() => {
      result.current.ingestFiles([pngFile()]);
    });
    await waitFor(() => {
      expect(result.current.hasFailedUpload).toBe(true);
    });
    vi.mocked(showToast.error).mockClear();
    expect(result.current.refuseSendForFailedUpload()).toBe(true);
    expect(showToast.error).toHaveBeenCalledWith({ title: 'chat.attachment.failedRefusal' });

    act(() => {
      result.current.dismissUpload(result.current.uploads[0]?.localId ?? '');
    });
    expect(result.current.hasFailedUpload).toBe(false);
    expect(result.current.refuseSendForFailedUpload()).toBe(false);
  });
});
