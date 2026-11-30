import { Injectable, Logger } from '@nestjs/common';
import {
  PlanFeatureAccessMode,
  type PlanFeatureKey,
  PlanFeatureWindow,
} from '../../../generated/prisma';
import {
  OPEN_RESEARCH_ALLOWANCE_RULE,
  RESEARCH_ALLOWANCE_FEATURES,
} from '../../plans/constants/research-allowance.constants';
import { PlanBillingRepository } from '../../plans/repositories/plan-billing.repository';
import { type FeatureRuleValues } from '../../plans/types/feature-rule-values.types';
import { FeatureUsageRepository } from '../repositories/feature-usage.repository';
import { featurePeriodKey } from '../utilities/feature-window.utility';
import {
  type FeatureAllowanceSnapshot,
  type FeatureReservationResult,
  type ObservedFeatureSnapshotInput,
  type ObservedFeatureUsageInput,
} from '../types/quota.types';

// Feature allowances are enforced here, on the server, against a durable
// ledger. A cleared browser, a second device or a replayed request must never
// hand a Free user a second lifetime trial.
//
// The reserve → consume/release cycle exists so a failed run is not charged:
// the trial is held before execution and only spent once the user actually
// received a result.
@Injectable()
export class FeaturePolicyService {
  private readonly logger = new Logger(FeaturePolicyService.name);

  constructor(
    private readonly planBilling: PlanBillingRepository,
    private readonly usage: FeatureUsageRepository,
  ) {}

  async evaluate(params: {
    userId: string;
    planId: string | null;
    feature: PlanFeatureKey;
    billingPeriodKey: string | null;
  }): Promise<FeatureAllowanceSnapshot> {
    this.logger.debug(`evaluate: user=${params.userId} feature=${params.feature}`);
    const rule = await this.ruleFor(params.planId, params.feature);
    // No plan or no rule is an incomplete policy, and an incomplete policy
    // fails CLOSED rather than granting the feature (`ruleFor` has the one exception).
    if (!rule || rule.accessMode === PlanFeatureAccessMode.DISABLED) {
      return this.deniedSnapshot(params.feature);
    }
    if (rule.accessMode === PlanFeatureAccessMode.ENABLED) {
      const periodKey = featurePeriodKey(rule.window, new Date(), params.billingPeriodKey);
      const used = await this.usage.countActive({
        userId: params.userId,
        feature: params.feature,
        periodKey,
      });
      return {
        feature: params.feature,
        allowed: true,
        limit: null,
        used,
        remaining: null,
        window: null,
      };
    }
    return this.limitedSnapshot(params, rule);
  }

  /**
   * The plan's rule. A plan with no rule for web search or web fetch counts them
   * uncapped: it could always do both, and only a configured rule may refuse.
   */
  private async ruleFor(
    planId: string | null,
    feature: PlanFeatureKey,
  ): Promise<FeatureRuleValues | null> {
    if (!planId) return null;
    const rule = await this.planBilling.findFeatureRule(planId, feature);
    if (rule) return rule;
    return RESEARCH_ALLOWANCE_FEATURES.includes(feature) ? OPEN_RESEARCH_ALLOWANCE_RULE : null;
  }

  private deniedSnapshot(feature: PlanFeatureKey): FeatureAllowanceSnapshot {
    return { feature, allowed: false, limit: null, used: 0, remaining: null, window: null };
  }

  private async limitedSnapshot(
    params: { userId: string; feature: PlanFeatureKey; billingPeriodKey: string | null },
    rule: FeatureRuleValues,
  ): Promise<FeatureAllowanceSnapshot> {
    const limit = rule.limit ?? 0;
    const periodKey = featurePeriodKey(rule.window, new Date(), params.billingPeriodKey);
    const used = await this.usage.countActive({
      userId: params.userId,
      feature: params.feature,
      periodKey,
    });
    return {
      feature: params.feature,
      allowed: used < limit,
      limit,
      used,
      remaining: Math.max(0, limit - used),
      window: rule.window,
    };
  }

  // Holds one run of the allowance. Idempotent per requestId, so a retry of the
  // same request reuses its reservation instead of consuming a second run.
  async reserve(params: {
    userId: string;
    planId: string | null;
    feature: PlanFeatureKey;
    requestId: string;
    billingPeriodKey: string | null;
  }): Promise<FeatureReservationResult> {
    const rule = await this.ruleFor(params.planId, params.feature);
    if (!rule || rule.accessMode === PlanFeatureAccessMode.DISABLED) {
      this.logger.warn(`reserve: denied user=${params.userId} feature=${params.feature}`);
      return { ok: false, reason: 'FEATURE_DISABLED', used: 0, limit: 0 };
    }
    const periodKey = featurePeriodKey(rule.window, new Date(), params.billingPeriodKey);
    const limit = rule.accessMode === PlanFeatureAccessMode.LIMITED ? (rule.limit ?? 0) : null;
    // The count and the write are one atomic step in the repository, so concurrent
    // reserves cannot overshoot the cap.
    const outcome = await this.usage.reserveWithinLimit({
      ...params,
      window: rule.window,
      periodKey,
      limit,
    });
    if (!outcome.held) {
      this.logger.warn(
        `reserve: exhausted user=${params.userId} feature=${params.feature} used=${outcome.used} limit=${limit}`,
      );
      return {
        ok: false,
        reason: 'FEATURE_TRIAL_EXHAUSTED',
        used: outcome.used,
        limit: limit ?? 0,
      };
    }
    this.logger.log(`reserve: held user=${params.userId} feature=${params.feature}`);
    return { ok: true, reservationId: outcome.record.id };
  }

  async consume(reservationId: string): Promise<void> {
    await this.usage.consume(reservationId);
    this.logger.debug(`consume: reservation=${reservationId}`);
  }

  async release(reservationId: string): Promise<void> {
    await this.usage.release(reservationId);
    this.logger.debug(`release: reservation=${reservationId}`);
  }

  async observe(params: ObservedFeatureUsageInput): Promise<void> {
    this.logger.debug(`observe: user=${params.userId} feature=${params.feature}`);
    const record = await this.usage.reserve({
      ...params,
      planId: null,
      window: PlanFeatureWindow.LIFETIME,
      periodKey: 'LIFETIME',
    });
    await this.usage.consume(record.id);
    this.logger.log(`observe: recorded user=${params.userId} feature=${params.feature}`);
  }

  async evaluateObserved(params: ObservedFeatureSnapshotInput): Promise<FeatureAllowanceSnapshot> {
    this.logger.debug(`evaluateObserved: user=${params.userId} feature=${params.feature}`);
    const used = await this.usage.countActive({
      ...params,
      periodKey: 'LIFETIME',
    });
    return {
      feature: params.feature,
      allowed: true,
      limit: null,
      used,
      remaining: null,
      window: null,
    };
  }
}
