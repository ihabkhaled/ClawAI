import { Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';

import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { OAuthSignInService } from '../../oauth/services/oauth-sign-in.service';
import type { SignInStart } from '../types/connect-request.types';
import { ConnectSignInPort } from './connect-sign-in.port';

/**
 * The real sign-in start: the existing OAuth service, for one of the user's installs. `OAuthSignInService`
 * is optional here so this module boots even when the OAuth module does not export it; the Connect choice
 * then reports "needs admin setup" instead of failing the app.
 */
@Injectable()
export class OAuthConnectSignInAdapter extends ConnectSignInPort {
  constructor(@Optional() private readonly signIn?: OAuthSignInService) {
    super();
  }

  async startForInstall(
    userId: string,
    installId: string,
    connectRequestId: string,
  ): Promise<SignInStart> {
    if (this.signIn === undefined) {
      throw new ServiceUnavailableException('Sign-in is not available');
    }
    // The callback is single use and bound to the browser that starts it: the cookie is returned to the caller.
    const started = await this.signIn.start(
      { kind: OAuthOwnerKind.INSTALL, userId, id: installId },
      { connectRequestId },
    );
    return { authorizeUrl: started.authorizeUrl, cookie: started.cookie };
  }
}
