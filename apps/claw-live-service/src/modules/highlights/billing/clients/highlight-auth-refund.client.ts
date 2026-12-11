import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_REFUND_PATH,
  HIGHLIGHT_REFUND_TIMEOUT_MS,
} from '../constants/highlight-refund.constants';
import { highlightAuthRefundReplySchema } from '../schemas/highlight-refund.schema';
import type { HighlightRefundReply } from '../types/highlight-refund.types';

/** Asks auth-service to return what a user paid for named holds. A repeat moves no money. */
@Injectable()
export class HighlightAuthRefundClient {
  private readonly logger = new Logger(HighlightAuthRefundClient.name);

  /** Null when auth did not confirm anything: ask again later. */
  async refund(
    userId: string,
    since: Date,
    requestIds: readonly string[],
  ): Promise<HighlightRefundReply | null> {
    const base = AppConfig.get().AUTH_SERVICE_URL;
    const url = `${base}${HIGHLIGHT_REFUND_PATH}`;
    assertSafeRequestUrl(url, declaredHost(base));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}`,
        },
        body: JSON.stringify({ userId, since: since.toISOString(), requestIds }),
        signal: AbortSignal.timeout(HIGHLIGHT_REFUND_TIMEOUT_MS),
      });
      const parsed = response.ok
        ? highlightAuthRefundReplySchema.safeParse(await response.json().catch(() => null))
        : null;
      if (parsed?.success !== true) {
        this.logger.warn(`refund not confirmed status=${String(response.status)}`);
        return null;
      }
      return parsed.data;
    } catch {
      this.logger.warn('refund not confirmed: auth-service unreachable');
      return null;
    }
  }
}
