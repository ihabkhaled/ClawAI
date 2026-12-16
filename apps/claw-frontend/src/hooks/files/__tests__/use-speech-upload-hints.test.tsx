import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useSpeechUploadHints } from '@/hooks/files/use-speech-upload-hints';
import { queryKeys } from '@/repositories/shared/query-keys';

let mockThreadId: string | undefined = 'thread-1';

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
  const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useSpeechUploadHints(), { wrapper }).result.current;
}

describe('useSpeechUploadHints', () => {
  it('sends the language and the thread words with a voice or video note', () => {
    mockThreadId = 'thread-1';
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
