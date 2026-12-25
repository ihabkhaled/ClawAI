import { Injectable, Logger } from '@nestjs/common';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';

import { PaygRejectionException } from '../../../common/errors';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import { QuotaService } from '../../quota/services/quota.service';
import { isTokenWindowShort, planTokenLimits } from '../../quota/utilities/quota-window.utility';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { isCreditChargingOn } from '../utilities/credit-metering.utility';
import { isTrialOver } from '../../plans/utilities/trial-over.utility';
import { CREDIT_MIN_USEFUL_OUTPUT_TOKENS } from '../constants/credit-window.constants';
import { type TokenWindowCall } from '../types/credit.types';
import { isCostFreeProvider } from '../utilities/payg-classification.utility';
import { planMoneyLimitMicroUsd } from '../utilities/plan-money-limit.utility';

/**
 * The plan's monthly usage limit (REQ-QUOTA-001) on a call the platform would pay: a call that takes NO credit
 * hold (read aloud, a picture or video retry, any direct route) or one admitted on the free allowance.
 *
 * Free on purpose, so never asked: a provider on the operator's own hardware, and a Threads call (the plan's
 * Threads allowance and the job's spend cap limit it). The caller skips administrators, and decides whether the
 * user's bought credit pays past the limit.
 *
 * Reads the plan here rather than through `EntitlementsService`: that module imports the credit module.
 */
@Injectable()
export class CreditPlanCeilingService {
  private readonly logger = new Logger(CreditPlanCeilingService.name);

  constructor(
    private readonly plans: PlansRepository,
    private readonly quota: QuotaService,
    private readonly settings: SystemSettingService,
  ) {}

  /** A failed read throws: the call is refused, as the token windows do. */
  async isReached(userId: string, provider: string, surface: PaygSurface): Promise<boolean> {
    // An ended trial has no plan money left: every call of it is paid from bought credit, or refused.
    if (await this.hasEndedTrial(userId)) {
      return true;
    }
    if (isCostFreeProvider(provider) || surface === PaygSurface.THREADS) {
      return false;
    }
    // The same plan the entitlements read limits the user by: the assignment in force, else the default plan.
    const plan =
      (await this.plans.findEffectiveForUser(userId, new Date())) ??
      (await this.plans.findDefault());
    return this.quota.isProviderCostReached(userId, planMoneyLimitMicroUsd(plan));
  }

  async hasEndedTrial(userId: string): Promise<boolean> {
    // With charging off nobody pays from credit, so an ended trial changes nothing here.
    return (
      isTrialOver(await this.plans.findActiveTrialState(userId), new Date()) &&
      (await isCreditChargingOn(this.settings, userId))
    );
  }

  /**
   * Does this call no longer fit a token window of the plan? Then it is paid from BOUGHT credit only. Never for a
   * provider on the operator's hardware, a Threads call or a call that uses no tokens.
   */
  async isTokenWindowShort(call: TokenWindowCall): Promise<boolean> {
    const { userId, provider, surface, promptTokens, requestedMaxOutputTokens } = call;
    if (
      isCostFreeProvider(provider) ||
      surface === PaygSurface.THREADS ||
      promptTokens + requestedMaxOutputTokens <= 0
    ) {
      return false;
    }
    const plan =
      (await this.plans.findEffectiveForUser(userId, new Date())) ??
      (await this.plans.findDefault());
    const limits = planTokenLimits(plan);
    if (limits === null) {
      return false;
    }
    const { windows } = await this.quota.getSnapshot(userId, limits);
    return isTokenWindowShort(windows ?? [], promptTokens + CREDIT_MIN_USEFUL_OUTPUT_TOKENS);
  }

  async assertUnderCeiling(userId: string, provider: string, surface: PaygSurface): Promise<void> {
    if (await this.isReached(userId, provider, surface)) {
      throw this.refusal(userId);
    }
  }

  /** Plan money and bought credit are both used up. The one refusal the clients read as "limit reached". */
  refusal(userId: string): PaygRejectionException {
    this.logger.warn(`refusal: monthly usage limit reached user=${userId}`);
    // 402: PaygMeter reads every other status as an outage and would lose the code.
    return new PaygRejectionException(BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED, 0, null);
  }
}
