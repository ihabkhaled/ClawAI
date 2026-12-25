import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

import {
  PLUGIN_CONSENT_MAX_WAITS,
  PLUGIN_CONSENT_WAIT_SLICE_MS,
} from '../constants/plugin-tools.constants';
import { ZERO_RETENTION_PREVIEW_RENEW_MS } from '../constants/zero-retention.constants';
import { ZeroRetentionRunStore } from '../repositories/zero-retention-run.store';
import { zeroRetentionErrorName } from '../utilities/zero-retention.utility';

/**
 * The arguments on a private run's permission card. They are never journaled: the server that waits for the answer
 * keeps renewing a short Redis lease, which any replica's stream reads. When the question ends the lease is deleted;
 * when the server dies it runs out by itself.
 */
@Injectable()
export class ZeroRetentionPreviewService implements OnModuleDestroy {
  private readonly logger = new Logger(ZeroRetentionPreviewService.name);

  private readonly renewals = new Map<string, NodeJS.Timeout>();

  constructor(private readonly store: ZeroRetentionRunStore) {}

  onModuleDestroy(): void {
    for (const timer of this.renewals.values()) clearInterval(timer);
    this.renewals.clear();
  }

  async hold(requestId: string, preview: string): Promise<void> {
    await this.store.leasePreview(requestId, preview);
    this.stopRenewing(requestId);
    // No question waits longer than the loop itself does, whatever happens to its end.
    const until = Date.now() + PLUGIN_CONSENT_MAX_WAITS * PLUGIN_CONSENT_WAIT_SLICE_MS;
    const timer = setInterval(() => {
      if (Date.now() >= until) {
        this.stopRenewing(requestId);
        return;
      }
      void this.renew(requestId, preview);
    }, ZERO_RETENTION_PREVIEW_RENEW_MS);
    timer.unref();
    this.renewals.set(requestId, timer);
  }

  read(requestId: string): Promise<string | null> {
    return this.store.readPreview(requestId);
  }

  async release(requestId: string): Promise<void> {
    this.stopRenewing(requestId);
    await this.store.dropPreview(requestId);
  }

  private stopRenewing(requestId: string): void {
    clearInterval(this.renewals.get(requestId));
    this.renewals.delete(requestId);
  }

  private async renew(requestId: string, preview: string): Promise<void> {
    try {
      await this.store.leasePreview(requestId, preview);
      // The question ended while this write was on its way.
      if (!this.renewals.has(requestId)) await this.store.dropPreview(requestId);
    } catch (error: unknown) {
      this.logger.warn(
        `renew: preview lease not renewed for request ${requestId}: ${zeroRetentionErrorName(error)}`,
      );
    }
  }
}
