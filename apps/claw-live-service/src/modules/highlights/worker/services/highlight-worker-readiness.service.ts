import { Injectable, Logger } from '@nestjs/common';

import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_PING_TIMEOUT_MS,
} from '../../gateway/constants/highlight-gateway.constants';
import { highlightGatewayPingReplySchema } from '../../gateway/schemas/highlight-gateway-reply.schema';
import type { HighlightGatewayClient } from '../clients/highlight-gateway.client';
import {
  HIGHLIGHT_WORKER_READY_ATTEMPTS,
  HIGHLIGHT_WORKER_READY_INTERVAL_MS,
  HIGHLIGHT_WORKER_READY_LOG_EVERY,
} from '../constants/highlight-worker-runtime.constants';
import type { HighlightWorkerDatabaseProbe } from '../types/highlight-worker.types';

/**
 * Waits, before the engine starts (so before the first heartbeat), until the restricted database role
 * can read the migrated tables AND the gateway accepts the worker's token. live-service writes the
 * role after it migrates, so a first deploy waits here instead of crash looping, and a wrong token or
 * a missing role leaves the container unhealthy. Bounded: after it, the process exits.
 */
@Injectable()
export class HighlightWorkerReadinessService {
  private readonly logger = new Logger(HighlightWorkerReadinessService.name);

  async waitUntilReady(
    database: HighlightWorkerDatabaseProbe,
    gateway: Pick<HighlightGatewayClient, 'call'>,
    waitMs = HIGHLIGHT_WORKER_READY_INTERVAL_MS,
    attempts = HIGHLIGHT_WORKER_READY_ATTEMPTS,
  ): Promise<void> {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const missing = await this.missing(database, gateway);
      if (missing === null) return;
      if (attempt % HIGHLIGHT_WORKER_READY_LOG_EVERY === 1) {
        this.logger.warn(`waiting for ${missing} attempt=${String(attempt)}/${String(attempts)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    throw new Error('HIGHLIGHT_WORKER_NOT_READY');
  }

  /** What is not there yet, or null. Never an error's text: it may name a connection string. */
  private async missing(
    database: HighlightWorkerDatabaseProbe,
    gateway: Pick<HighlightGatewayClient, 'call'>,
  ): Promise<string | null> {
    try {
      await database.probe();
    } catch {
      return 'the highlight database role and tables';
    }
    try {
      await gateway.call(HIGHLIGHT_GATEWAY_PATHS.ping, {}, highlightGatewayPingReplySchema, {
        timeoutMs: HIGHLIGHT_GATEWAY_PING_TIMEOUT_MS,
      });
    } catch {
      return 'the live-service gateway to accept this worker';
    }
    return null;
  }
}
