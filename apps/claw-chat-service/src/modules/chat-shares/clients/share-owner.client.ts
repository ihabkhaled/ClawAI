import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { ENTITLEMENTS_TIMEOUT_MS } from '../../../common/constants/execution.constants';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  SHARE_OWNER_CHECK_BATCH,
  SHARE_OWNER_CHECK_PATH,
} from '../constants/share-owner.constants';
import { blockedOwnersSchema } from '../dto/share-owner.dto';

/**
 * Asks auth-service which owners may not show a public page now (suspended, banned, pending or gone). Asked on
 * every read, so a lost or unconsumed suspension event leaves nothing public. No answer is a 503, never a page.
 */
@Injectable()
export class ShareOwnerClient {
  private readonly logger = new Logger(ShareOwnerClient.name);

  async blockedAmong(ownerIds: readonly string[]): Promise<ReadonlySet<string>> {
    const ids = [...new Set(ownerIds)];
    const blocked = new Set<string>();
    for (let at = 0; at < ids.length; at += SHARE_OWNER_CHECK_BATCH) {
      for (const id of await this.ask(ids.slice(at, at + SHARE_OWNER_CHECK_BATCH))) {
        blocked.add(id);
      }
    }
    return blocked;
  }

  private async ask(ids: string[]): Promise<string[]> {
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().AUTH_SERVICE_URL}${SHARE_OWNER_CHECK_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: { ids },
        timeoutMs: ENTITLEMENTS_TIMEOUT_MS,
      });
      const parsed = blockedOwnersSchema.safeParse(response.data);
      if (response.ok && parsed.success) {
        return parsed.data.blocked;
      }
      this.logger.warn(`ask: auth-service answered status=${String(response.status)}`);
    } catch (error: unknown) {
      this.logger.warn(`ask: failed (${error instanceof Error ? error.name : 'unknown'})`);
    }
    throw new ServiceUnavailableException();
  }
}
