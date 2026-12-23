import { Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';

import { InstallToolsManager } from '../../runtime/managers/install-tools.manager';
import { ConnectRequestState } from '../../../common/enums/connect-request-status.enum';
import { OAuthSignInListenerRegistry } from '../../oauth/managers/oauth-sign-in-listener.registry';
import type { OAuthSignInFinished, OAuthSignInListener } from '../../oauth/types/oauth.types';
import { CONNECT_LISTING_TIMEOUT_MS } from '../constants/connect-requests.constants';
import { ConnectRequestsRepository } from '../repositories/connect-requests.repository';

/**
 * Hears how a sign-in that a connect request started ended. A finished sign-in settles every open request of
 * the user for that platform as CONNECTED; one the user cancelled closes this request as DECLINED ("Not now"); one
 * that failed technically closes it as EXPIRED (so the platform can be offered again). Either way the waiting turn
 * answers without the platform instead of waiting for the card to lapse. Idempotent, and a missed call is
 * harmless: the wait and list routes also settle from the install's real state.
 */
@Injectable()
export class ConnectSignInListener implements OAuthSignInListener, OnModuleInit {
  private readonly logger = new Logger(ConnectSignInListener.name);

  constructor(
    private readonly registry: OAuthSignInListenerRegistry,
    private readonly requests: ConnectRequestsRepository,
    // Absent (a hand-built spec) -> the tool list is read later, on the first turn that offers the platform.
    @Optional() private readonly installTools?: InstallToolsManager,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  /** Loads this user's own tool list after the sign-in. A failure never fails the sign-in: it is read again on the first turn. */
  private async listTools(userId: string, installId: string): Promise<void> {
    if (this.installTools === undefined) return;
    try {
      await this.installTools.refresh(
        userId,
        installId,
        AbortSignal.timeout(CONNECT_LISTING_TIMEOUT_MS),
      );
    } catch {
      this.logger.warn(`listTools: the tools of install ${installId} were not listed`);
    }
  }

  async onSignInFinished(event: OAuthSignInFinished): Promise<void> {
    const now = new Date();
    if (event.outcome === 'CONNECTED' && event.installId !== null) {
      await this.listTools(event.userId, event.installId);
      await this.requests.markConnectedForSlugs(
        event.userId,
        new Map([[event.slug, event.installId]]),
        now,
      );
      return;
    }
    // A real cancel counts as "Not now" (the platform is not offered again in that chat). A technical failure only
    // ends the wait: closing it as DECLINED would hide the platform from the chat for a fault that was not the user's.
    const closed = await this.requests.decide({
      id: event.connectRequestId,
      userId: event.userId,
      status:
        event.outcome === 'DENIED' ? ConnectRequestState.DECLINED : ConnectRequestState.EXPIRED,
      now,
    });
    this.logger.log(
      `onSignInFinished: request ${event.connectRequestId} sign-in ${event.outcome}, closed=${String(closed)}`,
    );
  }
}
