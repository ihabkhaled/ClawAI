import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import {
  ACCOUNT_STANDING_PATH,
  ACCOUNT_STANDING_TIMEOUT_MS,
} from '../constants/account-standing.constants';
import type { BlockedAccountsResponse } from '../types/account-standing.types';

/**
 * Asks auth-service, the owner of bans, suspensions and deletions, which accounts may no longer
 * hold an agent credential. `null` means "unknown": the caller must not read it as "allowed".
 */
@Injectable()
export class AccountStandingClient {
  private readonly logger = new Logger(AccountStandingClient.name);

  async findBlocked(userIds: readonly string[]): Promise<string[] | null> {
    const config = AppConfig.get();
    const token = config.INTER_SERVICE_AUTH_TOKEN;
    if (!token) {
      this.logger.error('findBlocked: INTER_SERVICE_AUTH_TOKEN is not set');
      return null;
    }
    try {
      const response = await httpRequest<BlockedAccountsResponse>({
        url: `${config.AUTH_SERVICE_URL}${ACCOUNT_STANDING_PATH}`,
        method: HttpMethod.POST,
        headers: { Authorization: `Service ${token}` },
        body: { ids: userIds },
        timeoutMs: ACCOUNT_STANDING_TIMEOUT_MS,
        allowedHosts: declaredHost(config.AUTH_SERVICE_URL),
      });
      if (!response.ok || !Array.isArray(response.data.blocked)) {
        this.logger.warn(`findBlocked: auth-service answered ${String(response.status)}`);
        return null;
      }
      const asked = new Set(userIds);
      // Only an id that was asked about can be revoked, whatever the answer holds.
      return response.data.blocked.filter((id): id is string => asked.has(id));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`findBlocked: auth-service unreachable (${message})`);
      return null;
    }
  }
}
