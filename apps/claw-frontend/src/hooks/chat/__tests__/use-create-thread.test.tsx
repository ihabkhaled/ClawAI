import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useCreateThread } from '@/hooks/chat/use-create-thread';
import { useCreateContextPack } from '@/hooks/context-packs/use-create-context-pack';
import { useCreateMemory } from '@/hooks/memory/use-create-memory';

const refused = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/repositories/chat/chat.repository', () => ({
  chatRepository: { createThread: refused },
}));
vi.mock('@/repositories/context-packs/context-packs.repository', () => ({
  contextPacksRepository: { createContextPack: refused },
}));
vi.mock('@/repositories/memory/memory.repository', () => ({
  memoryRepository: { createMemory: refused },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => `translated:${key}` }),
}));
vi.mock('@/components/ui/use-toast', () => ({ toast }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('a plan refusal while creating something', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refused.mockRejectedValue(
      Object.assign(new Error('Plan trial expired'), { code: 'PLAN_TRIAL_EXPIRED', status: 403 }),
    );
  });

  it.each([
    ['chat', () => useCreateThread().createThread as (data: never) => void],
    ['context pack', () => useCreateContextPack().createContextPack as (data: never) => void],
    ['memory', () => useCreateMemory().createMemory as (data: never) => void],
  ])('is shown in the reader language for a new %s', async (_name, useCreate) => {
    const { result } = renderHook(useCreate, { wrapper });
    act(() => result.current({} as never));

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0]?.[0]).toMatchObject({
      description: 'translated:chat.errors.planTrialExpired',
    });
  });
});
