import { randomUUID } from 'node:crypto';

import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type PaygMayStartResult,
  PaygMeter,
  type PaygPlatformCostInput,
} from '@claw/shared-entitlements';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import type { SpendScope } from '../types/research-governance.types';
import { ResearchSpendService } from './research-spend.service';

/**
 * The plan's monthly money limit on a search or a page read a user asks for directly (chat's web
 * search uses the same routes): asked before any vendor is called, and what the call then cost is
 * recorded for that user, once, under one request id.
 */
@Injectable()
export class DirectResearchMoneyService {
  private readonly logger = new Logger(DirectResearchMoneyService.name);

  constructor(
    private readonly payg: PaygMeter,
    private readonly spend: ResearchSpendService,
  ) {}

  async run<T>(userId: string, work: () => Promise<T>): Promise<T> {
    await this.assertMayStart(userId);
    const scope: SpendScope = { userId, tally: [], closed: false };
    try {
      return await this.spend.runInScope(scope, work);
    } finally {
      scope.closed = true;
      void this.book(scope);
    }
  }

  private async assertMayStart(userId: string): Promise<void> {
    const ask = (): Promise<PaygMayStartResult> =>
      this.payg.mayStart({ userId, surface: PaygSurface.CHAT });
    let answer = await ask();
    // One retry for a short slowness: the question only reads.
    if (!answer.allowed && answer.reason === 'TRY_AGAIN') answer = await ask();
    if (answer.allowed) return;
    if (answer.reason === 'LIMIT_REACHED') {
      throw new BusinessException(
        BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
        BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    this.logger.warn(`direct research not started reason=${answer.reason}`);
    throw new BusinessException(
      'errors.permissions.unavailable',
      ResearchErrorCode.ENTITLEMENTS_UNAVAILABLE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  /** The units go to the user's day row as before; their cost goes to auth. Never throws. */
  private async book(scope: SpendScope): Promise<void> {
    if (scope.tally.length === 0) return;
    try {
      const totals = await this.spend.totalsFor(scope.tally);
      void this.spend.addToDayRow(scope.userId, totals);
      const unpaid = totals.costMicroUsd - (scope.paidMicroUsd ?? 0);
      if (unpaid <= 0) return;
      const record: PaygPlatformCostInput = {
        userId: scope.userId,
        requestId: `research:direct:${randomUUID()}`,
        provider: 'RESEARCH',
        model: totals.searchCalls > 0 ? 'web-search' : 'page-read',
        surface: PaygSurface.CHAT,
        costMicroUsd: unpaid,
        occurredAt: new Date(),
      };
      let sent = await this.payg.recordPlatformCost(record);
      if (sent.status === 'KEEP') sent = await this.payg.recordPlatformCost(record);
      if (sent.status !== 'RECORDED' && sent.status !== 'ALREADY_RECORDED') {
        this.logger.error(`direct research cost not recorded request=${record.requestId}`);
      }
    } catch (error: unknown) {
      this.logger.error(
        `direct research cost not booked: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }
}
