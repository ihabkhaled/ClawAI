import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  type FeatureSettlementOutcome,
} from '@claw/shared-entitlements';

import { ResearchCallMoneyService } from '../../modules/governance/services/research-call-money.service';
import { RESEARCH_USAGE_SETTLE_WAIT_MS } from '../constants/research-run-budget.constants';
import { ResearchErrorCode } from '../enums/research-error-code.enum';
import { BusinessException } from '../errors/business.exception';
import { featureReservationSchema } from '../schemas/feature-reservation.schema';
import type {
  ResearchCallHold,
  ResearchCallPrice,
  ReservedResearchFeature,
} from '../types/research-usage.types';
import { researchAllowanceRefusal } from '../utilities/research-allowance.utility';
import { isOnJobBudget, isPaidByJob } from '../utilities/deep-job-budget-scope.utility';
import { trialRefusal } from '../utilities/trial-refusal.utility';
import { waitAtMost } from '../utilities/wait-at-most.utility';

@Injectable()
export class ResearchUsageService {
  private readonly logger = new Logger(ResearchUsageService.name);

  /** Money holds waiting for their call to end, by the token `reserve` answered. */
  private readonly held = new Map<string, ResearchCallHold>();

  constructor(
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
    private readonly money?: ResearchCallMoneyService,
  ) {}

  /**
   * Before one search or page read: the plan's allowance unit, then its money. Answers the token to
   * settle with, or null when nothing was taken. A money refusal gives the unit back and is thrown.
   */
  async reserve(
    userId: string,
    feature: ReservedResearchFeature,
    requestId: string,
    provider?: ResearchCallPrice,
  ): Promise<string | null> {
    if (isPaidByJob(userId)) {
      // A bought Deep research job was paid from credit when it started (ADR-311).
      return null;
    }
    const unit = await this.reserveUnit(userId, feature, requestId);
    const hold = await this.holdMoney(unit, () =>
      this.money?.hold(userId, feature, requestId, provider),
    );
    if (hold === null) return unit;
    const token = unit ?? `money:${requestId}`;
    this.held.set(token, hold);
    return token;
  }

  private async holdMoney(
    unit: string | null,
    take: () => Promise<ResearchCallHold | null> | undefined,
  ): Promise<ResearchCallHold | null> {
    try {
      return (await take()) ?? null;
    } catch (error) {
      await this.settle(unit, 'RELEASE');
      throw error;
    }
  }

  /**
   * Holds one unit of the plan's allowance BEFORE the work. Throws the plan
   * refusal when the allowance does not cover it. Answers null when there is
   * nothing to settle: an unmetered caller, or auth-service unreachable (a plan
   * limit is a business rule, so the work runs, ADR-110). An answer that cannot
   * be read is not a yes.
   */
  private async reserveUnit(
    userId: string,
    feature: ReservedResearchFeature,
    requestId: string,
  ): Promise<string | null> {
    if (isOnJobBudget(userId)) {
      // An included Deep research job uses its own caps, not the allowance (ADR-307); its money is still asked.
      return null;
    }
    let answer: unknown;
    try {
      answer = await this.entitlements.reserveFeatureUsage({ userId, feature, requestId });
    } catch (error) {
      const refused = trialRefusal(error);
      if (refused !== null) throw refused;
      this.logger.warn(
        `reserve: feature=${feature} request=${requestId} unavailable, allowing: ${(error as Error).message}`,
      );
      return null;
    }
    const decision = featureReservationSchema.safeParse(answer);
    if (!decision.success) {
      this.logger.error(`reserve: feature=${feature} request=${requestId} unreadable answer`);
      throw new BusinessException(
        'errors.permissions.unavailable',
        ResearchErrorCode.ENTITLEMENTS_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (decision.data.allowed) {
      return decision.data.reservationId;
    }
    this.logger.log(
      `reserve: refused user=${userId} feature=${feature} reason=${decision.data.reason}`,
    );
    throw researchAllowanceRefusal(feature, decision.data);
  }

  /**
   * CONSUME when the work delivered, RELEASE when it did not. Never throws: a
   * delivered result is not turned into an error. A settlement that fails leaves
   * the unit held until its period ends. A slow one is not waited for past
   * `RESEARCH_USAGE_SETTLE_WAIT_MS`: it goes on, and the results are delivered.
   */
  async settle(reservationId: string | null, outcome: FeatureSettlementOutcome): Promise<void> {
    if (reservationId === null) {
      return;
    }
    await waitAtMost(this.settleBoth(reservationId, outcome), RESEARCH_USAGE_SETTLE_WAIT_MS);
  }

  private async settleBoth(token: string, outcome: FeatureSettlementOutcome): Promise<void> {
    const hold = this.held.get(token);
    this.held.delete(token);
    await Promise.all([
      hold === undefined ? undefined : this.money?.settle(hold, outcome === 'CONSUME'),
      token.startsWith('money:') ? undefined : this.deliverSettlement(token, outcome),
    ]);
  }

  private async deliverSettlement(
    reservationId: string,
    outcome: FeatureSettlementOutcome,
  ): Promise<void> {
    try {
      await this.entitlements.settleFeatureUsage(reservationId, outcome);
    } catch (error) {
      this.logger.error(
        `settle: reservation=${reservationId} outcome=${outcome} failed: ${(error as Error).message}`,
      );
    }
  }
}
