import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import type { HighlightJobRefund } from '../../../../generated/prisma';
import { currentRoleRunsLiveLoops } from '../../../../common/utilities/live-role.utility';
import { HighlightAuthRefundClient } from '../clients/highlight-auth-refund.client';
import {
  HIGHLIGHT_REFUND_BATCH,
  HIGHLIGHT_REFUND_INTERVAL_MS,
  HIGHLIGHT_REFUND_MAX_REQUEST_IDS,
  HIGHLIGHT_REFUND_MAX_RETRY_MS,
  HIGHLIGHT_REFUND_RETRY_MS,
  HIGHLIGHT_REFUND_SETTLE_WINDOW_MS,
} from '../constants/highlight-refund.constants';
import { HIGHLIGHT_AUTH_DEBIT_CLOCK_MARGIN_MS } from '../constants/highlight-wallet.constants';
import { HighlightRefundRepository } from '../repositories/highlight-refund.repository';
import { highlightRefundHoldsSchema } from '../schemas/highlight-refund.schema';
import { highlightDebitGroups } from '../utilities/highlight-wallet-groups.utility';

/**
 * Refunds, in full, every job that failed without delivering one clip (ADR-280). The row was written
 * by the database with the FAILED status, so a restart or an outage only delays it. Each pass first
 * cancels what the job still owes, then asks auth to return what was paid; auth returns each hold
 * once, so a pass can be repeated any number of times. Runs where the money is (`api` and `all`).
 */
@Injectable()
export class HighlightRefundService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightRefundService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly refunds: HighlightRefundRepository,
    private readonly auth: HighlightAuthRefundClient,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsLiveLoops()) return;
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_REFUND_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async tick(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const row of await this.refunds.findDue(now, HIGHLIGHT_REFUND_BATCH)) {
        const delay = Math.min(
          HIGHLIGHT_REFUND_MAX_RETRY_MS,
          HIGHLIGHT_REFUND_RETRY_MS * 2 ** Math.min(row.attempts, 10),
        );
        if (!(await this.refunds.claim(row, new Date(now.getTime() + delay)))) continue;
        await this.settle(row, now);
      }
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.name : 'unknown error';
      this.logger.warn(`refund pass failed: ${reason}`);
    } finally {
      this.running = false;
    }
  }

  /** One attempt. Never logs an amount or a user. */
  private async settle(row: HighlightJobRefund, now: Date): Promise<void> {
    const holds = highlightRefundHoldsSchema.safeParse(row.holds);
    if (!holds.success) {
      this.logger.error(`refund holds are unreadable jobId=${row.jobId}`);
      return;
    }
    const [group] = highlightDebitGroups(holds.data.map((hold) => ({ ...hold, jobId: row.jobId })));
    if (group === undefined) {
      await this.refunds.save(row.jobId, {
        refundedMicroUsd: 0n,
        completedAt: now,
        nextAttemptAt: now,
      });
      return;
    }
    await this.refunds.cancelOwed(group.requestIds);
    const since = new Date(row.jobCreatedAt.getTime() - HIGHLIGHT_AUTH_DEBIT_CLOCK_MARGIN_MS);
    let refunded = 0n;
    for (let at = 0; at < group.requestIds.length; at += HIGHLIGHT_REFUND_MAX_REQUEST_IDS) {
      const ids = group.requestIds.slice(at, at + HIGHLIGHT_REFUND_MAX_REQUEST_IDS);
      const reply = await this.auth.refund(row.userId, since, ids);
      if (reply === null || reply.pending) return;
      refunded += BigInt(reply.refundedMicroUsd);
    }
    const closeAt = new Date(row.createdAt.getTime() + HIGHLIGHT_REFUND_SETTLE_WINDOW_MS);
    const isLast = now >= closeAt;
    await this.refunds.save(row.jobId, {
      refundedMicroUsd: refunded,
      completedAt: isLast ? now : null,
      nextAttemptAt: isLast ? now : closeAt,
    });
    this.logger.log(`refunded jobId=${row.jobId} closed=${String(isLast)}`);
  }
}
