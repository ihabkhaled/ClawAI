import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useUploadFile } from '@/hooks/files/use-upload-file';
import { filesRepository } from '@/repositories/files/files.repository';
import { ApiClientError } from '@/services/shared/api-client';

const mockUpload = vi.fn<(file: File) => Promise<string>>();
vi.mock('@/hooks/files/use-chunked-upload', () => ({
  useChunkedUpload: () => ({ upload: mockUpload, progress: null, isUploading: false, error: null }),
}));
vi.mock('@/repositories/files/files.repository', () => ({
  filesRepository: { uploadFile: vi.fn() },
}));
const mockToast = vi.fn();
vi.mock('@/components/ui/use-toast', () => ({ toast: (options: unknown) => mockToast(options) }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useUploadFile (Files page)', () => {
  // 2026-11-29: the page sent a 50 MB file as one request, which outlived the 30 s timeout.
  it('uploads through the chunked path the chat uses, never as one whole-file request', async () => {
    mockUpload.mockResolvedValue('file-1');
    const file = new File([new Uint8Array(10)], 'big.mp4', { type: 'video/mp4' });
    const { result } = renderHook(() => useUploadFile(), { wrapper });

    act(() => result.current.uploadFile(file));

    await waitFor(() => expect(mockUpload).toHaveBeenCalledWith(file));
    expect(filesRepository.uploadFile).not.toHaveBeenCalled();
  });

  // The server's English, and its field-level validation text, stay off an upload surface.
  it.each([400, 403, 422])('reads an unmapped %i as the generic upload failure', async (status) => {
    mockToast.mockClear();
    mockUpload.mockRejectedValue(
      new ApiClientError({
        message: 'server english',
        status,
        code: 'SOMETHING_NEW',
        errors: { filename: ['server field english'] },
      }),
    );
    const { result } = renderHook(() => useUploadFile(), { wrapper });

    act(() => result.current.uploadFile(new File([new Uint8Array(10)], 'a.mp4')));

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'files.fileUploadFailed' }),
      ),
    );
  });

  it.each([
    [
      'CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE',
      413,
      'mediaUi.uploadRefusal.chunkedExceedsDeclaredSize',
    ],
    ['CHUNKED_UPLOAD_TOO_MANY_SESSIONS', 429, 'mediaUi.uploadRefusal.chunkedTooManySessions'],
  ])('shows the translated sentence for %s, never the server text', async (code, status, key) => {
    mockToast.mockClear();
    mockUpload.mockRejectedValue(new ApiClientError({ message: 'server english', status, code }));
    const { result } = renderHook(() => useUploadFile(), { wrapper });

    act(() => result.current.uploadFile(new File([new Uint8Array(10)], 'a.mp4')));

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ description: key })),
    );
  });
});
