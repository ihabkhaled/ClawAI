import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { OAuthOwnerKind } from '../../../../common/enums/oauth-owner-kind.enum';
import { OAuthConnectSignInAdapter } from '../oauth-connect-sign-in.adapter';

describe('OAuthConnectSignInAdapter', () => {
  it("starts the sign-in for the owner's install and ties it to the connect request", async () => {
    const cookie = { name: 'c', value: 'v', maxAgeMs: 1000 };
    const signIn = {
      start: vi.fn().mockResolvedValue({
        authorizeUrl: 'https://idp.example/authorize',
        expiresAt: 'x',
        cookie,
      }),
    };

    const out = await new OAuthConnectSignInAdapter(signIn as never).startForInstall(
      'user-1',
      'inst-1',
      'req-1',
    );

    expect(signIn.start).toHaveBeenCalledWith(
      { kind: OAuthOwnerKind.INSTALL, userId: 'user-1', id: 'inst-1' },
      { connectRequestId: 'req-1' },
    );
    expect(out).toEqual({ authorizeUrl: 'https://idp.example/authorize', cookie });
  });

  it('without the OAuth service the Connect choice is unavailable, not a crash', async () => {
    await expect(
      new OAuthConnectSignInAdapter().startForInstall('u', 'i', 'r'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
