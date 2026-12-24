import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren, ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ClawConstants from '@/constants';
import { PluginAuthKind } from '@/enums/plugin-auth-kind.enum';
import { PluginConnectStatus } from '@/enums/plugin-connect-request.enum';
import { useBestOfNPoll } from '@/hooks/chat/use-best-of-n-poll';
import { useConsensusPoll } from '@/hooks/chat/use-consensus-poll';
import { useLabPollBudget } from '@/hooks/chat/use-lab-poll-budget';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { PluginConnectRequestView } from '@/types/plugin-connect.types';

// Review K, M1: a lab gave up after 60 polls (3 minutes) while a connect card may hold the run for
// ten, so the card vanished and the page showed neither answer nor error while the run went on and
// spent. A poll made while a card is open is no longer counted. Shrunk counts keep this fast.
const TEST_MAX = 3;
vi.mock('@/constants', async (importOriginal) => {
  const actual = await importOriginal<typeof ClawConstants>();
  return {
    ...actual,
    MAX_CONSENSUS_POLL_COUNT: 3,
    CONSENSUS_POLL_INTERVAL_MS: 5,
    MAX_BEST_OF_N_POLL_COUNT: 3,
    BEST_OF_N_POLL_INTERVAL_MS: 5,
  };
});

const getMessagesPaginatedMock = vi.fn();
vi.mock('@/repositories/chat/chat.repository', () => ({
  chatRepository: {
    getMessagesPaginated: (...args: unknown[]) => getMessagesPaginatedMock(...args),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

function openCard(): PluginConnectRequestView {
  return {
    id: 'c1',
    slug: 'example',
    name: 'Example',
    iconKey: 'plug',
    authKind: PluginAuthKind.OAuth2Pkce,
    reason: 'NEEDS_ACCOUNT',
    status: PluginConnectStatus.Pending,
    conversationId: null,
    messageId: null,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  };
}

/** The server's card timings, as the card host caches them; pollMaxMs is the card wait the budget follows. */
function setTiming(client: QueryClient, pollMaxMs: number): void {
  client.setQueryData(queryKeys.plugins.connectTiming(), {
    pollFastMs: 2000,
    pollSlowMs: 5000,
    pollFastWindowMs: 180_000,
    pollMaxMs,
    lingerMs: 4000,
    closeDelayMs: 1500,
  });
}

function makeWrapper(client: QueryClient): (props: PropsWithChildren) => ReactElement {
  return function Wrapper({ children }: PropsWithChildren): ReactElement {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('lab result polling while a card is open', () => {
  let client: QueryClient;

  beforeEach(() => {
    getMessagesPaginatedMock.mockReset().mockResolvedValue({ data: [] });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    setTiming(client, 660_000);
  });

  it('useLabPollBudget: counts polls normally and says when the budget is used up', () => {
    const { result } = renderHook(() => useLabPollBudget(TEST_MAX, 1000), {
      wrapper: makeWrapper(client),
    });
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(true);
  });

  it('useLabPollBudget: a poll made while a card is open is not counted', () => {
    client.setQueryData(queryKeys.plugins.connectPending(null), [openCard()]);
    const { result } = renderHook(() => useLabPollBudget(TEST_MAX, 1000), {
      wrapper: makeWrapper(client),
    });
    for (let poll = 0; poll < 20; poll += 1) {
      expect(result.current.spend()).toBe(false);
    }
    client.setQueryData(queryKeys.plugins.connectPending(null), []);
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(true);
  });

  it('useLabPollBudget: the pause is bounded by twice the server card wait, so nothing polls forever', () => {
    client.setQueryData(queryKeys.plugins.connectPending(null), [openCard()]);
    setTiming(client, 10_000);
    // 20 s of pause allowance at one poll a second is 20 free polls, then counting resumes.
    const { result } = renderHook(() => useLabPollBudget(TEST_MAX, 1000), {
      wrapper: makeWrapper(client),
    });
    for (let poll = 0; poll < 20; poll += 1) {
      expect(result.current.spend()).toBe(false);
    }
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(true);
  });

  it('useLabPollBudget: counts every poll until the server timing is known', () => {
    const bare = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    bare.setQueryData(queryKeys.plugins.connectPending(null), [openCard()]);
    const { result } = renderHook(() => useLabPollBudget(TEST_MAX, 1000), {
      wrapper: makeWrapper(bare),
    });
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(false);
    expect(result.current.spend()).toBe(true);
  });

  it('useLabPollBudget: reset starts a new run with a full budget', () => {
    const { result } = renderHook(() => useLabPollBudget(TEST_MAX, 1000), {
      wrapper: makeWrapper(client),
    });
    result.current.spend();
    result.current.spend();
    result.current.reset();
    expect(result.current.spend()).toBe(false);
  });

  it('useConsensusPoll keeps polling past its cap while a card is open, then gives up when it is gone', async () => {
    client.setQueryData(queryKeys.plugins.connectPending(null), [openCard()]);
    const { result } = renderHook(() => useConsensusPoll('thread-1'), {
      wrapper: makeWrapper(client),
    });

    await waitFor(() => {
      expect(getMessagesPaginatedMock.mock.calls.length).toBeGreaterThan(TEST_MAX * 3);
    });
    expect(result.current.isPolling).toBe(true);

    client.setQueryData(queryKeys.plugins.connectPending(null), []);
    await waitFor(() => {
      expect(result.current.isPolling).toBe(false);
    });
  });

  it('useBestOfNPoll keeps polling past its cap while a card is open', async () => {
    client.setQueryData(queryKeys.plugins.connectPending(null), [openCard()]);
    const { result } = renderHook(() => useBestOfNPoll('thread-2'), {
      wrapper: makeWrapper(client),
    });

    await waitFor(() => {
      expect(getMessagesPaginatedMock.mock.calls.length).toBeGreaterThan(TEST_MAX * 3);
    });
    expect(result.current.isPolling).toBe(true);
  });

  it('useBestOfNPoll still stops at its cap when no card is open', async () => {
    const { result } = renderHook(() => useBestOfNPoll('thread-3'), {
      wrapper: makeWrapper(client),
    });
    await waitFor(() => {
      expect(result.current.isPolling).toBe(false);
    });
    expect(getMessagesPaginatedMock.mock.calls.length).toBeLessThanOrEqual(TEST_MAX + 1);
  });
});
