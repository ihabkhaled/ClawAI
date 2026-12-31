import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import type { PropsWithChildren, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useOrchestrationComposer } from '@/hooks/chat/use-orchestration-composer';

vi.mock('@/hooks/files/use-chunked-upload', () => ({
  useChunkedUpload: () => ({
    upload: vi.fn(async () => {
      throw new Error('Network error');
    }),
    progress: null,
    isUploading: false,
    error: null,
  }),
}));
vi.mock('@/hooks/files/use-files', () => ({ useFiles: () => ({ files: [] }) }));
vi.mock('@/repositories/files/files.repository', () => ({
  filesRepository: { cancelProcessing: vi.fn() },
}));
vi.mock('@/hooks/research/use-research-providers', () => ({
  useResearchProviders: () => ({ providers: [], isLoading: false }),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/utilities', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  showToast: { success: vi.fn(), error: vi.fn(), apiError: vi.fn() },
}));

function wrapper({ children }: PropsWithChildren): ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client }, children);
}

describe('useOrchestrationComposer with a failed upload (every lab, rules/59)', () => {
  it('does not run without the file', async () => {
    const run = vi.fn();
    const { result } = renderHook(() => useOrchestrationComposer(), { wrapper });

    act(() => {
      result.current.ingestFiles([new File(['x'], 'a.png', { type: 'image/png' })]);
    });
    await waitFor(() => {
      expect(result.current.attachmentChips).not.toBeNull();
      expect(result.current.isUploading).toBe(false);
    });
    act(() => {
      result.current.guardedSend(run, { topic: 'read the file' });
    });

    expect(run).not.toHaveBeenCalled();
  });
});
