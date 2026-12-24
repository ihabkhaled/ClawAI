import { Injectable, Logger } from '@nestjs/common';

import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import {
  MILLISECONDS_PER_DAY,
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_BATCHES,
} from '../constants/retention.constants';
import { RetentionRepository } from '../repositories/retention.repository';
import { type RetentionCounts } from '../types/retention.types';

/**
 * Removes invocation rows and consent requests older than the admin setting
 * `invocations.retentionDays` (default 90), and OAuth sign-ins that ran out.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    private readonly repository: RetentionRepository,
    private readonly settings: RuntimeSettingsManager,
  ) {}

  async sweep(now: Date): Promise<RetentionCounts> {
    const days = await this.settings.loadRetentionDays();
    const cutoff = new Date(now.getTime() - days * MILLISECONDS_PER_DAY);
    const counts = {
      invocations: await this.drain(() =>
        this.repository.deleteInvocationsBefore(cutoff, RETENTION_BATCH_SIZE),
      ),
      consentRequests: await this.drain(() =>
        this.repository.deleteConsentRequestsBefore(cutoff, RETENTION_BATCH_SIZE),
      ),
      connectRequests: await this.drain(() =>
        this.repository.deleteConnectRequestsBefore(cutoff, RETENTION_BATCH_SIZE),
      ),
      oauthStates: await this.repository.deleteExpiredOAuthStates(now),
    };
    this.logger.log(
      `sweep: days=${String(days)} invocations=${String(counts.invocations)} consentRequests=${String(counts.consentRequests)} connectRequests=${String(counts.connectRequests)} oauthStates=${String(counts.oauthStates)}`,
    );
    return counts;
  }

  private async drain(deleteBatch: () => Promise<number>): Promise<number> {
    let total = 0;
    for (let batch = 0; batch < RETENTION_MAX_BATCHES; batch += 1) {
      const deleted = await deleteBatch();
      total += deleted;
      if (deleted < RETENTION_BATCH_SIZE) break;
    }
    return total;
  }
}
