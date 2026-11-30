import { Inject, Injectable } from '@nestjs/common';
import {
  EntitlementsAdapter,
  EntitlementsRequestError,
  isModelAllowedForUsage,
  ModelUsageType,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import {
  ApiErrorCode,
  HighlightErrorCode,
  type HighlightModelAdmissionView,
  type HighlightModelRef,
  PlanModelAccessMode,
} from '@claw/shared-types';
import { modelMatchKey } from '@claw/shared-utilities';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightModelCatalogClient } from '../clients/highlight-model-catalog.client';
import { HIGHLIGHT_ADMISSION_CONCURRENCY } from '../constants/highlight-models.constants';
import { HIGHLIGHT_ENTITLEMENTS_ADAPTER } from '../constants/highlight-models-tokens.constants';
import {
  highlightPickKey,
  isHighlightGenerationProvider,
} from '../utilities/highlight-pick.utility';
import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import {
  highlightPlatformStyle,
  isHighlightPlatformPaidPlan,
} from '../../contracts/utilities/highlight-platform-paid.utility';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';

/**
 * Whether each pick may be used, before a job exists: offered, priced with its own published price,
 * allowed by the plan as a chosen and compared model (cost class included), and whether it reads
 * images. A Free pick must also be one the platform can call with its own key. chat-service checks
 * the plan facts again on every call of a paid job; HighlightPlatformPickManager on a Free one. Any fact that cannot be read refuses the
 * whole request. No rate leaves this class.
 */
@Injectable()
export class HighlightModelAdmissionManager {
  constructor(
    @Inject(HIGHLIGHT_ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
    private readonly catalog: HighlightModelCatalogClient,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async admit(
    userId: string,
    picks: readonly HighlightModelRef[],
  ): Promise<HighlightModelAdmissionView[]> {
    if (picks.length === 0) return [];
    const [plan, exposed, vision] = await Promise.all([
      this.planOf(userId),
      this.catalog.exposedKeys(picks),
      this.catalog.visionKeys(),
    ]);
    if (exposed === null || vision === null) throw this.unavailable();
    const platformCalls = await this.platformCallRule(plan);
    const keys = picks.map((pick) => highlightPickKey(pick));
    const viewOf = async (
      pick: HighlightModelRef,
      index: number,
    ): Promise<HighlightModelAdmissionView> => {
      const key = keys.at(index) ?? '';
      const refusal =
        keys.indexOf(key) < index
          ? HighlightErrorCode.HIGHLIGHT_MODELS_INVALID
          : await this.refusalOf(plan, pick, exposed.has(key) && platformCalls(pick.provider));
      return {
        provider: pick.provider,
        model: pick.model,
        supportsVision: vision.has(modelMatchKey(pick.provider, pick.model)),
        refusal,
      };
    };
    const views: HighlightModelAdmissionView[] = [];
    // Each answer may need a price lookup, and the picker asks about a whole catalog.
    for (let start = 0; start < picks.length; start += HIGHLIGHT_ADMISSION_CONCURRENCY) {
      const batch = picks.slice(start, start + HIGHLIGHT_ADMISSION_CONCURRENCY);
      views.push(...(await Promise.all(batch.map((pick, index) => viewOf(pick, start + index)))));
    }
    return views;
  }

  /** A Free job's picks are paid by the platform, which can only call some providers itself. */
  private async platformCallRule(
    plan: UserEntitlements | null,
  ): Promise<(provider: string) => boolean> {
    if (!isHighlightPlatformPaidPlan(plan?.plan?.slug)) return () => true;
    const { config } = await this.policy.active();
    return (provider) => highlightPlatformStyle(config, provider) !== null;
  }

  /** Null for an ended trial: that plan gives no AI. Any other failure refuses the whole request. */
  private async planOf(userId: string): Promise<UserEntitlements | null> {
    try {
      return await this.entitlements.getEntitlements(userId);
    } catch (error: unknown) {
      if (
        error instanceof EntitlementsRequestError &&
        error.errorCode === ApiErrorCode.PLAN_TRIAL_EXPIRED.toString()
      ) {
        return null;
      }
      throw this.unavailable();
    }
  }

  private async refusalOf(
    plan: UserEntitlements | null,
    pick: HighlightModelRef,
    isExposed: boolean,
  ): Promise<HighlightErrorCode | null> {
    if (plan === null || !isExposed || isHighlightGenerationProvider(pick.provider)) {
      return HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED;
    }
    const rate = await this.pricing.rateFor(pick.provider, pick.model);
    if (rate === null) throw this.unavailable();
    if (!rate.isPriced || rate.isFallbackRate) return HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED;
    return this.planAllows(plan, pick, rate)
      ? null
      : HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED;
  }

  private planAllows(
    plan: UserEntitlements,
    pick: HighlightModelRef,
    rate: HighlightModelRate,
  ): boolean {
    const { costClass } = rate.rates;
    const classAllowed =
      plan.isAdmin ||
      plan.modelAccessMode !== PlanModelAccessMode.ALLOW_COST_CLASSES ||
      (plan.allowedCostClasses ?? []).includes(costClass);
    return (
      classAllowed &&
      [ModelUsageType.PRIMARY, ModelUsageType.COMPARE].every((usage) =>
        isModelAllowedForUsage(plan, pick.provider, pick.model, usage, costClass),
      )
    );
  }

  private unavailable(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE);
  }
}
