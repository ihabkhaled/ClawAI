import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PAYG_RESERVATION_TTL_MS } from '@claw/shared-constants';
import { CachedSettingsReader } from '@claw/shared-settings';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { DEEP_RESEARCH_MS_PER_SECOND } from '../constants/deep-research-allowance.constants';
import {
  DEEP_RESEARCH_TOP_UP_SWEEP_BATCH,
  DEEP_RESEARCH_TOP_UP_SWEEP_INTERVAL_MS,
  DEEP_RESEARCH_TOP_UP_SWEEP_LOCK_KEY,
  DEEP_RESEARCH_TOP_UP_SWEEP_LOCK_TTL_SECONDS,
} from '../constants/deep-research-top-up-sweep.constants';
import { DeepResearchExtensionRepository } from '../repositories/deep-research-extension.repository';
import { DeepResearchCreditService } from './deep-research-credit.service';

/**
 * Makes sure a refused top-up keeps no money. The call that charges gives its charge back itself when it finds the
 * refusal; one that dies between the two, after the job was already settled, leaves a charge nobody looks at again.
 * Every refused top-up is looked at once here, late enough that no hold of its charge can still be open. Giving back
 * is idempotent, so replicas and a repeat move nothing twice.
 */
@Injectable()
export class DeepResearchTopUpSweeperService {
  private readonly logger = new Logger(DeepResearchTopUpSweeperService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly extensions: DeepResearchExtensionRepository,
    private readonly credit: DeepResearchCreditService,
    private readonly tunables: CachedSettingsReader,
  ) {}

  @Interval(DEEP_RESEARCH_TOP_UP_SWEEP_INTERVAL_MS)
  async sweep(): Promise<void> {
    const owner = randomUUID();
    let acquired = false;
    try {
      acquired = await this.redis.acquireLock(
        DEEP_RESEARCH_TOP_UP_SWEEP_LOCK_KEY,
        owner,
        DEEP_RESEARCH_TOP_UP_SWEEP_LOCK_TTL_SECONDS,
      );
      if (acquired) await this.refundRefused(new Date());
    } catch (error) {
      this.logger.error(`sweep: failed: ${(error as Error).message}`);
    } finally {
      if (acquired) {
        await this.redis.releaseLock(DEEP_RESEARCH_TOP_UP_SWEEP_LOCK_KEY, owner).catch(() => false);
      }
    }
  }

  /** One pass. A hold that is still open, or a failed row, is looked at again in the next one. */
  async refundRefused(now: Date): Promise<void> {
    const staleMs =
      this.tunables.get(authSettingsRegistry.settings.deepResearchClaimStaleSeconds) *
      DEEP_RESEARCH_MS_PER_SECOND;
    const before = new Date(now.getTime() - staleMs - PAYG_RESERVATION_TTL_MS);
    const topUps = await this.extensions.listUnchecked(before, DEEP_RESEARCH_TOP_UP_SWEEP_BATCH);
    for (const { id, creditRequestId, admission } of topUps) {
      try {
        const { pending, refundedMicroUsd } = await this.credit.refund({
          userId: admission.userId,
          creditRequestId,
          since: admission.createdAt,
        });
        if (pending) continue;
        await this.extensions.markChecked(id, now);
        if (refundedMicroUsd > 0n) {
          this.logger.log(`top-up refused and paid back request=${admission.requestId}`);
        }
      } catch (error) {
        this.logger.error(
          `top-up refund failed request=${admission.requestId}: ${(error as Error).message}`,
        );
      }
    }
  }
}
