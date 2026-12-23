import { Injectable } from '@nestjs/common';

import { ConnectRequestsRepository } from './repositories/connect-requests.repository';

/**
 * The seam the OAuth callback calls when a sign-in finishes: every open connect request of this user for this
 * platform becomes CONNECTED. Idempotent. It is separate from the request routes so the OAuth module can import it
 * without a cycle. A sign-in that finishes without calling it is still noticed: the wait and list routes settle
 * open requests from the install's real state.
 */
@Injectable()
export class ConnectCompletionService {
  constructor(private readonly requests: ConnectRequestsRepository) {}

  async completeForInstall(userId: string, slug: string, installId: string): Promise<number> {
    return this.requests.markConnectedForSlugs(userId, new Map([[slug, installId]]), new Date());
  }
}
