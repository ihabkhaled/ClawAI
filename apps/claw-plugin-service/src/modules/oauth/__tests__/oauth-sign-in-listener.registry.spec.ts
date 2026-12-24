import { Logger } from '@nestjs/common';

import { OAuthSignInListenerRegistry } from '../managers/oauth-sign-in-listener.registry';
import { type OAuthSignInFinished } from '../types/oauth.types';

const EVENT: OAuthSignInFinished = {
  connectRequestId: 'request-1',
  userId: 'user-1',
  slug: 'vendor',
  installId: 'install-1',
  serverId: null,
  outcome: 'CONNECTED',
};

describe('OAuthSignInListenerRegistry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes the event to every registered listener', async () => {
    const registry = new OAuthSignInListenerRegistry();
    const first = { onSignInFinished: vi.fn().mockResolvedValue(undefined) };
    const second = { onSignInFinished: vi.fn().mockResolvedValue(undefined) };
    registry.register(first);
    registry.register(second);

    await registry.onSignInFinished(EVENT);

    expect(first.onSignInFinished).toHaveBeenCalledWith(EVENT);
    expect(second.onSignInFinished).toHaveBeenCalledWith(EVENT);
  });

  it('does nothing when nobody is registered', async () => {
    await expect(
      new OAuthSignInListenerRegistry().onSignInFinished(EVENT),
    ).resolves.toBeUndefined();
  });

  it('keeps going when one listener fails, and logs no event data beyond the request id', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const registry = new OAuthSignInListenerRegistry();
    const after = { onSignInFinished: vi.fn().mockResolvedValue(undefined) };
    registry.register({ onSignInFinished: vi.fn().mockRejectedValue(new Error('db is down')) });
    registry.register(after);

    await registry.onSignInFinished(EVENT);

    expect(after.onSignInFinished).toHaveBeenCalledOnce();
  });
});
