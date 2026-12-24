import { describe, expect, it, vi } from 'vitest';

import { ConnectRequestState } from '../../../../common/enums/connect-request-status.enum';
import { ConnectSignInListener } from '../connect-sign-in.listener';

function build(refresh: ReturnType<typeof vi.fn> = vi.fn().mockResolvedValue({ kind: 'STORED' })) {
  const registry = { register: vi.fn() };
  const requests = {
    markConnectedForSlugs: vi.fn().mockResolvedValue(1),
    decide: vi.fn().mockResolvedValue(true),
  };
  return {
    registry,
    requests,
    refresh,
    listener: new ConnectSignInListener(registry as never, requests as never, { refresh } as never),
  };
}
const event = {
  connectRequestId: 'req-1',
  userId: 'user-1',
  slug: 'github',
  installId: 'inst-1',
  serverId: null,
};

describe('ConnectSignInListener', () => {
  it('registers itself with the sign-in when the module starts', () => {
    const { listener, registry } = build();
    listener.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(listener);
  });

  it("a finished sign-in settles the owner's open requests for that platform as connected", async () => {
    const { listener, requests } = build();

    await listener.onSignInFinished({ ...event, outcome: 'CONNECTED' });

    expect(requests.markConnectedForSlugs).toHaveBeenCalledWith(
      'user-1',
      new Map([['github', 'inst-1']]),
      expect.any(Date),
    );
    expect(requests.decide).not.toHaveBeenCalled();
  });

  it('loads the user own tool list for the signed-in install before the request settles', async () => {
    const { listener, refresh, requests } = build();

    await listener.onSignInFinished({ ...event, outcome: 'CONNECTED' });

    expect(refresh).toHaveBeenCalledWith('user-1', 'inst-1', expect.any(AbortSignal));
    expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(
      requests.markConnectedForSlugs.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('a failed tool listing never fails the sign-in: the request still settles', async () => {
    const { listener, requests } = build(vi.fn().mockRejectedValue(new Error('platform down')));

    await expect(
      listener.onSignInFinished({ ...event, outcome: 'CONNECTED' }),
    ).resolves.toBeUndefined();

    expect(requests.markConnectedForSlugs).toHaveBeenCalledTimes(1);
  });

  it('lists no tools for a failed sign-in', async () => {
    const { listener, refresh } = build();

    await listener.onSignInFinished({ ...event, outcome: 'FAILED' });

    expect(refresh).not.toHaveBeenCalled();
  });

  it('a sign-in the user cancelled closes only that owner\'s request as declined ("Not now")', async () => {
    const { listener, requests } = build();

    await listener.onSignInFinished({ ...event, outcome: 'DENIED' });

    expect(requests.decide).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'req-1',
        userId: 'user-1',
        status: ConnectRequestState.DECLINED,
      }),
    );
    expect(requests.markConnectedForSlugs).not.toHaveBeenCalled();
  });

  it('a sign-in that failed technically is not "Not now": it ends the wait but the platform can be offered again (kg item 4)', async () => {
    const { listener, requests } = build();

    await listener.onSignInFinished({ ...event, outcome: 'FAILED' });

    expect(requests.decide).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'req-1',
        userId: 'user-1',
        status: ConnectRequestState.EXPIRED,
      }),
    );
    expect(requests.markConnectedForSlugs).not.toHaveBeenCalled();
  });
});
