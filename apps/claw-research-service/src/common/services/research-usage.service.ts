import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  type FeatureSettlementOutcome,
} from '@claw/shared-entitlements';

import { RESEARCH_USAGE_SETTLE_WAIT_MS } from '../constants/research-run-budget.constants';
import { ResearchErrorCode } from '../enums/research-error-code.enum';
import { BusinessException } from '../errors/business.exception';
import { featureReservationSchema } from '../schemas/feature-reservation.schema';
import type { ReservedResearchFeature } from '../types/research-usage.types';
import { researchAllowanceRefusal } from '../utilities/research-allowance.utility';
import { isOnJobBudget } from '../utilities/deep-job-budget-scope.utility';
import { trialRefusal } from '../utilities/trial-refusal.utility';
import { waitAtMost } from '../utilities/wait-at-most.utility';

@Injectable()
export class ResearchUsageService {
  private readonly logger = new Logger(ResearchUsageService.name);

  constructor(@Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter) {}

  /**
   * Holds one unit of the plan's allowance BEFORE the work. Throws the plan
   * refusal when the allowance does not cover it. Answers null when there is
   * nothing to settle: an unmetered caller, or auth-service unreachable (a plan
   * limit is a business rule, so the work runs, ADR-110). An answer that cannot
   * be read is not a yes.
   */
  async reserve(
    userId: string,
    feature: ReservedResearchFeature,
    requestId: string,
  ): Promise<string | null> {
    if (isOnJobBudget(userId)) {
      // A Deep research job spends its own budget (ADR-307): nothing is held, so nothing is settled.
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
    await waitAtMost(this.deliverSettlement(reservationId, outcome), RESEARCH_USAGE_SETTLE_WAIT_MS);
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
