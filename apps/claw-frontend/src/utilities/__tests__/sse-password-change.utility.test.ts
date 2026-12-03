import { beforeEach, describe, expect, it, vi } from 'vitest';

import { connectSse } from '@/utilities/sse.utility';

const { answer, isPending } = vi.hoisted(() => ({
  answer: vi.fn(),
  isPending: vi.fn((): boolean => true),
}));

vi.mock('@/utilities/api.utility', () => ({ getAccessToken: () => 'test-token' }));
vi.mock('@/lib/password-change-gate', () => ({
  answerPasswordChangeRefusal: answer,
  isPasswordChangePending: isPending,
}));

function refusal(): Response {
  return {
    ok: false,
    status: 403,
    json: () => Promise.resolve({ errorCode: 'PASSWORD_CHANGE_REQUIRED' }),
  } as unknown as Response;
}

describe('a stream refused with PASSWORD_CHANGE_REQUIRED', () => {
  beforeEach(() => {
    answer.mockReset().mockResolvedValue(null);
    isPending.mockReturnValue(true);
  });

  it('stops: one request, no reconnect and no error for the screen', async () => {
    const fetchMock = vi.fn().mockResolvedValue(refusal());
    vi.stubGlobal('fetch', fetchMock);
    const onError = vi.fn();
    const onReconnect = vi.fn();

    connectSse('/stream', { onMessage: vi.fn(), onError, onReconnect });
    await vi.waitFor(() => expect(answer).toHaveBeenCalledWith('test-token'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onReconnect).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('leaves another 403 to the caller', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ errorCode: 'INSUFFICIENT_PERMISSIONS' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const onError = vi.fn();

    const connection = connectSse('/stream', { onMessage: vi.fn(), onError }, { reconnect: false });
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());

    expect(answer).not.toHaveBeenCalled();
    connection.close();
    vi.unstubAllGlobals();
  });
});
