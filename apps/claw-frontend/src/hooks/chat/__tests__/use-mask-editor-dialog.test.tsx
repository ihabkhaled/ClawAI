import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useMaskEditorDialog } from '@/hooks/chat/use-mask-editor-dialog';
import { filesRepository } from '@/repositories/files/files.repository';
import { ApiClientError } from '@/services/shared/api-client';

vi.mock('@/hooks/chat/use-authenticated-file-blob', () => ({
  useAuthenticatedFileBlob: () => ({ blobUrl: 'blob:source', isLoading: false, error: null }),
}));
vi.mock('@/hooks/files/use-attachment-file-meta', () => ({
  useAttachmentFileMeta: () => ({ file: { filename: 'photo.png' } }),
}));
vi.mock('@/hooks/chat/use-mask-editor', () => ({
  useMaskEditor: () => ({
    hasPaint: true,
    exportMask: () => ({ base64: 'AAAA', sizeBytes: 3, width: 1, height: 1 }),
    setMode: vi.fn(),
    setBrushPercent: vi.fn(),
  }),
}));
vi.mock('@/repositories/files/files.repository', () => ({
  filesRepository: { uploadFile: vi.fn() },
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

const mockedUpload = vi.mocked(filesRepository.uploadFile);

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

async function applyAndReadError(failure: Error): Promise<string | null> {
  mockedUpload.mockRejectedValue(failure);
  const { result } = renderHook(
    () => useMaskEditorDialog({ fileId: 'file-1', onClose: vi.fn(), onApplied: vi.fn() }),
    { wrapper },
  );
  act(() => result.current.onApply());
  await waitFor(() => expect(result.current.errorMessage).not.toBeNull());
  return result.current.errorMessage;
}

describe('useMaskEditorDialog apply', () => {
  it('uploads the PNG as a mask, so the file library does not list it', async () => {
    mockedUpload.mockReset().mockResolvedValue({ id: 'mask-1' } as never);
    const onApplied = vi.fn();
    const { result } = renderHook(
      () => useMaskEditorDialog({ fileId: 'file-1', onClose: vi.fn(), onApplied }),
      { wrapper },
    );

    act(() => result.current.onApply());

    await waitFor(() => expect(onApplied).toHaveBeenCalledWith('file-1', 'mask-1'));
    expect(mockedUpload).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'mask-photo.png', purpose: 'IMAGE_MASK' }),
    );
  });
});

describe('useMaskEditorDialog upload refusal', () => {
  beforeEach(() => {
    // Braces matter: a function returned from beforeEach runs as a cleanup.
    mockedUpload.mockReset();
  });

  it.each([400, 403, 413, 422, 429])(
    'reads an unmapped %i as the translated save failure, never the server text',
    async (status) => {
      const failure = new ApiClientError({ message: 'server english', status, code: 'NEW_CODE' });
      expect(await applyAndReadError(failure)).toBe('chat.maskEdit.saveFailed');
    },
  );

  it('still says why for a refusal that has its own sentence', async () => {
    const failure = new ApiClientError({
      message: 'server english',
      status: 422,
      code: 'FILE_SECURITY_CHECK_FAILED',
      reasonCodes: ['antivirus_scan'],
    });
    expect(await applyAndReadError(failure)).toBe('mediaUi.uploadRefusal.infected');
  });
});
