import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Locale } from '@/enums/locale.enum';
import { useFilesPage } from '@/hooks/files/use-files-page';

// Real dictionaries: this asserts the sentence a person reads, in their language.
const localeState = vi.hoisted(() => ({ locale: 'en' }));
const uploadFile = vi.hoisted(() => vi.fn());

vi.mock('@/lib/i18n', async () => {
  const { getDictionary } = await import('@/lib/i18n/translations');
  const { resolveTranslation } = await import('@/lib/i18n/translation-resolver');
  return {
    useTranslation: () => ({
      t: (key: string, params?: Record<string, string | number>) =>
        resolveTranslation(getDictionary(localeState.locale as Locale), key, params),
      locale: localeState.locale,
      dir: 'ltr',
    }),
  };
});
vi.mock('@/hooks/files/use-files', () => ({
  useFiles: () => ({ files: [], meta: null, isLoading: false, isError: false, error: null }),
}));
vi.mock('@/hooks/files/use-upload-file', () => ({
  useUploadFile: () => ({ uploadFile, isPending: false, progressPercent: null }),
}));
vi.mock('@/hooks/files/use-delete-file', () => ({
  useDeleteFile: () => ({ deleteFile: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/files/use-file-delete-confirm', () => ({
  useFileDeleteConfirm: () => ({ requestDelete: vi.fn(), confirmDialogProps: {} }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

function selectFile(file: File): string | null {
  const { result } = renderHook(() => useFilesPage(), { wrapper });
  act(() => result.current.handleFileSelected(file));
  return result.current.fileValidationError;
}

function fileOfSize(bytes: number, name = 'big.pdf'): File {
  const file = new File([new Uint8Array(1)], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
}

describe('useFilesPage: a file the page refuses before it uploads', () => {
  beforeEach(() => {
    localeState.locale = 'en';
    uploadFile.mockClear();
  });

  it('says the file is too large in the composer sentence, not the schema English', () => {
    const message = selectFile(fileOfSize(60 * 1024 * 1024));

    expect(message).toBe('This file is larger than 50 MB.');
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('says an empty file is empty', () => {
    expect(selectFile(fileOfSize(0))).toBe('This file is empty.');
  });

  it.each(['ar', 'de', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'pt', 'ru', 'th', 'zh'])(
    'says it in %s, never in English',
    (locale) => {
      localeState.locale = locale;
      const message = selectFile(fileOfSize(60 * 1024 * 1024));

      expect(message).not.toBeNull();
      expect(message).not.toMatch(/File must be|larger than/u);
      expect(message).toContain('50');
    },
  );

  it('accepts a normal file and clears an earlier message', () => {
    const { result } = renderHook(() => useFilesPage(), { wrapper });
    act(() => result.current.handleFileSelected(fileOfSize(60 * 1024 * 1024)));
    expect(result.current.fileValidationError).not.toBeNull();

    act(() => result.current.handleFileSelected(fileOfSize(1024, 'ok.pdf')));

    expect(result.current.fileValidationError).toBeNull();
    expect(uploadFile).toHaveBeenCalledTimes(1);
  });
});
