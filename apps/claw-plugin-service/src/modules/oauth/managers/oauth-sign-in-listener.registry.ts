import { Injectable, Logger } from '@nestjs/common';

import { type OAuthSignInFinished, type OAuthSignInListener } from '../types/oauth.types';

/**
 * Where the connect-request module says it wants to hear how a sign-in ended. The sign-in lives in
 * OAuthModule and the connect requests in a module that imports it, so the dependency cannot point the
 * other way: the later module registers itself here when it starts. With nobody registered a finished
 * sign-in simply ends. A listener that throws is logged and never fails the sign-in.
 */
@Injectable()
export class OAuthSignInListenerRegistry implements OAuthSignInListener {
  private readonly logger = new Logger(OAuthSignInListenerRegistry.name);
  private readonly listeners = new Set<OAuthSignInListener>();

  register(listener: OAuthSignInListener): void {
    this.listeners.add(listener);
  }

  async onSignInFinished(event: OAuthSignInFinished): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener.onSignInFinished(event);
      } catch {
        this.logger.warn(
          `onSignInFinished: a listener failed for request ${event.connectRequestId}`,
        );
      }
    }
  }
}
