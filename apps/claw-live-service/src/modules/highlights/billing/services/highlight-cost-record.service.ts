import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PaygMeter, type PaygPlatformCostResult } from '@claw/shared-entitlements';
import { CachedSettingsReader } from '@claw/shared-settings';
import { PaygSurface } from '@claw/shared-types';

import { currentRoleHoldsHighlightMoney } from '../../../../common/utilities/live-role.utility';
import { highlightCostSettings } from '../../../tunable-settings/settings/highlight-cost.settings';
import { HIGHLIGHT_PAYG_METER } from '../constants/highlight-billing-tokens.constants';
import {
  HIGHLIGHT_COST_MS_PER_SECOND,
  HIGHLIGHT_COST_UNKNOWN_MODEL,
} from '../constants/highlight-cost-record.constants';
import { HighlightCostRecordSkip } from '../enums/highlight-cost-record-skip.enum';
import { HighlightCostRecordRepository } from '../repositories/highlight-cost-record.repository';
import type { HighlightCostRecordRow } from '../types/highlight-cost-record.types';
import {
  highlightCostRequestId,
  isMonthStartRefusal,
  planHighlightCostRecord,
} from '../utilities/highlight-cost-record.utility';

/**
 * Sends the vendor cost of finished Highlight jobs to auth, so it counts toward the user's monthly
 * money limit. It moves no credit and refuses nothing. A repeat is harmless (auth records each
 * requestId once), so a crash after the answer only sends the row again. Runs where the money is
 * (`api` and `all`); every replica may run it.
 */
@Injectable()
export class HighlightCostRecordService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightCostRecordService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private stopped = false;

  constructor(
    private readonly rows: HighlightCostRecordRepository,
    @Inject(HIGHLIGHT_PAYG_METER) private readonly payg: PaygMeter,
    private readonly settings: CachedSettingsReader,
  ) {}

  onModuleInit(): void {
    if (currentRoleHoldsHighlightMoney()) this.schedule();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** One pass. Never throws. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const claimed = await this.rows.claim({
        take: this.settings.get(highlightCostSettings.settings.batchSize),
        settleSeconds: this.settings.get(highlightCostSettings.settings.settleSeconds),
        retrySeconds: this.settings.get(highlightCostSettings.settings.retrySeconds),
      });
      for (const row of claimed) await this.record(row);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.name : 'unknown error';
      this.logger.warn(`platform cost pass failed: ${reason}`);
    } finally {
      this.running = false;
    }
  }

  private schedule(): void {
    if (this.stopped) return;
    const seconds = this.settings.get(highlightCostSettings.settings.intervalSeconds);
    this.timer = setTimeout(() => {
      void this.tick().then(() => this.schedule());
    }, seconds * HIGHLIGHT_COST_MS_PER_SECOND);
    this.timer.unref();
  }

  /** Ids only in every line: never a user, an amount or a model reply. */
  private async record(row: HighlightCostRecordRow): Promise<void> {
    const plan = planHighlightCostRecord(row);
    if (!plan.send) {
      if (plan.skip === HighlightCostRecordSkip.COST_UNKNOWN) {
        this.logger.error(`platform cost unknown, not sent costId=${row.id} jobId=${row.jobId}`);
      }
      await this.rows.markSkipped(row.id, plan.skip);
      return;
    }
    // Only what credit did not pay is left to count: nothing twice.
    const uncovered = plan.costMicroUsd - Number(await this.rows.coverByCredit(row));
    if (uncovered <= 0) {
      await this.rows.markSkipped(row.id, HighlightCostRecordSkip.PAID_BY_CREDIT);
      return;
    }
    const answer = await this.payg.recordPlatformCost({
      userId: plan.userId,
      requestId: highlightCostRequestId(row.idempotencyKey),
      provider: row.provider,
      model: row.model ?? HIGHLIGHT_COST_UNKNOWN_MODEL,
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      costMicroUsd: uncovered,
      occurredAt: row.createdAt,
    });
    await this.apply(row, answer);
  }

  private async apply(row: HighlightCostRecordRow, answer: PaygPlatformCostResult): Promise<void> {
    switch (answer.status) {
      case 'RECORDED':
      case 'ALREADY_RECORDED': {
        await this.rows.markRecorded(row.id);
        return;
      }
      case 'REFUSED': {
        const isClock =
          answer.code === 'PLATFORM_COST_OUT_OF_PERIOD' &&
          isMonthStartRefusal(row.createdAt, new Date());
        if (isClock) return;
        this.logger.error(
          `platform cost refused code=${answer.code} costId=${row.id} jobId=${row.jobId}`,
        );
        await this.rows.markSkipped(row.id, answer.code);
        return;
      }
      case 'KEEP': {
        // The claim lapses and the same body is sent again.
        this.logger.warn(
          `platform cost kept httpStatus=${String(answer.httpStatus)} costId=${row.id} jobId=${row.jobId}`,
        );
        return;
      }
    }
  }
}
