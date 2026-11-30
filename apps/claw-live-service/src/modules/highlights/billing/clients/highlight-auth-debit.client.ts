import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_AUTH_DEBIT_PATH,
  HIGHLIGHT_AUTH_DEBIT_TIMEOUT_MS,
} from '../constants/highlight-wallet.constants';
import { highlightAuthDebitReplySchema } from '../schemas/highlight-auth-debit.schema';
import type { HighlightDebitGroup } from '../types/highlight-wallet.types';

/** auth-service's read of what a user's wallet paid for named holds. It moves no money. */
@Injectable()
export class HighlightAuthDebitClient {
  private readonly logger = new Logger(HighlightAuthDebitClient.name);

  /** Micro-USD per group key, or null when auth cannot say. */
  async debits(
    userId: string,
    since: Date,
    groups: readonly HighlightDebitGroup[],
  ): Promise<ReadonlyMap<string, number> | null> {
    const base = AppConfig.get().AUTH_SERVICE_URL;
    const url = `${base}${HIGHLIGHT_AUTH_DEBIT_PATH}`;
    assertSafeRequestUrl(url, declaredHost(base));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}`,
        },
        body: JSON.stringify({ userId, since: since.toISOString(), groups }),
        signal: AbortSignal.timeout(HIGHLIGHT_AUTH_DEBIT_TIMEOUT_MS),
      });
      const parsed = response.ok
        ? highlightAuthDebitReplySchema.safeParse(await response.json().catch(() => null))
        : null;
      if (parsed?.success !== true) {
        this.logger.warn(`wallet debits unavailable status=${String(response.status)}`);
        return null;
      }
      return new Map(parsed.data.items.map((item) => [item.key, item.debitedMicroUsd]));
    } catch {
      this.logger.warn('wallet debits unavailable: auth-service unreachable');
      return null;
    }
  }
}
