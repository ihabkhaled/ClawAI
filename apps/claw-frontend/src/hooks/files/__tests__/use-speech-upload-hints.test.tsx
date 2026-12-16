import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RoutingMode } from '@/enums';
import { useSpeechUploadHints } from '@/hooks/files/use-speech-upload-hints';
import { queryKeys } from '@/repositories/shared/query-keys';

let mockThreadId: string | undefined = 'thread-1';
let mockRoutingMode: RoutingMode | undefined = RoutingMode.AUTO;

vi.mock('next/navigation', () => ({
  useParams: () => ({ threadId: mockThreadId }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'ar', dir: 'rtl' }),
}));

function renderHints(): (mimeType: string) => unknown {
  const queryClient = new QueryClient();
  queryClient.setQueryData(queryKeys.threads.messagesInfinite('thread-1'), {
    pages: [{ data: [{ content: 'سعر الذهب' }] }],
    pageParams: [1],
  });
  if (mockRoutingMode !== undefined) {
    queryClient.setQueryData(queryKeys.threads.detail('thread-1'), {
      id: 'thread-1',
      routingMode: mockRoutingMode,
    });
  }
  const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useSpeechUploadHints(), { wrapper }).result.current;
}

describe('useSpeechUploadHints', () => {
  beforeEach(() => {
    mockThreadId = 'thread-1';
    mockRoutingMode = RoutingMode.AUTO;
  });

  it('keeps the words of a local or privacy-first thread, or one of unknown mode, to itself', () => {
    for (const mode of [RoutingMode.LOCAL_ONLY, RoutingMode.PRIVACY_FIRST, undefined]) {
      mockRoutingMode = mode;
      expect(renderHints()('audio/webm')).not.toHaveProperty('sttContext');
    }
  });

  it('sends the language and the thread words with a voice or video note', () => {
    const hintsFor = renderHints();
    expect(hintsFor('audio/webm')).toMatchObject({ sttContext: 'سعر الذهب' });
    expect(hintsFor('video/mp4')).toHaveProperty('sttLanguageHint');
  });

  it('adds nothing to any other file', () => {
    expect(renderHints()('image/png')).toBeUndefined();
  });

  it('sends the language alone where there is no thread', () => {
    mockThreadId = undefined;
    expect(renderHints()('audio/ogg')).not.toHaveProperty('sttContext');
  });
});
