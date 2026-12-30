import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { EntityNotFoundException } from '../../../common/errors';
import { type PlanPriceVersion } from '../../../generated/prisma';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { ModelTokenPriceClient } from '../clients/model-token-price.client';
import { PlanAffordabilityRepository } from '../repositories/plan-affordability.repository';
import { PlansRepository } from '../repositories/plans.repository';
import { type AffordabilityOverridesDto } from '../dto/plan-affordability.dto';
import {
  type AffordabilityPreview,
  type AffordabilityRule,
  type HiddenPlanModel,
  type ModelTokenPrice,
  type PlanAffordabilityView,
} from '../types/plan-affordability.types';
import { type PlanWithAccess } from '../types/plans.types';
import {
  hiddenModelsForPlan,
  monthlyBudgetMicroUsd,
} from '../utilities/plan-affordability.utility';
import { planCreditTerms } from '../utilities/plan-credit-terms.utility';

/** Which models each plan can afford (ADR-350). Computed on read, never stored. */
@Injectable()
export class PlanAffordabilityService {
  constructor(
    private readonly tunables: CachedSettingsReader,
    private readonly prices: ModelTokenPriceClient,
    private readonly affordability: PlanAffordabilityRepository,
    private readonly plans: PlansRepository,
  ) {}

  /** What this user's plan hides now: nothing while the rule is off or the price list was never read. */
  async hiddenFor(plan: PlanWithAccess): Promise<HiddenPlanModel[]> {
    const { planModelAffordabilityEnabled } = authSettingsRegistry.settings;
    if (!this.tunables.get(planModelAffordabilityEnabled)) {
      return [];
    }
    const prices = await this.prices.list();
    if (prices === null) {
      return [];
    }
    const onSale = await this.affordability.listOnSaleMonthly();
    return this.viewOf(plan, onSale, prices, this.savedRule()).hidden;
  }

  /** Every live plan under the saved rule, or under the numbers an administrator is trying. */
  async preview(draft: Partial<AffordabilityRule>): Promise<AffordabilityPreview> {
    const rule = { ...this.savedRule(), ...draft };
    const [prices, onSale, plans] = await Promise.all([
      this.prices.list(),
      this.affordability.listOnSaleMonthly(),
      this.plans.findAll(),
    ]);
    return {
      ...rule,
      enabled: this.tunables.get(authSettingsRegistry.settings.planModelAffordabilityEnabled),
      pricesAvailable: prices !== null,
      plans: plans.map((plan) => this.viewOf(plan, onSale, prices ?? [], rule)),
    };
  }

  async saveOverrides(planId: string, dto: AffordabilityOverridesDto): Promise<void> {
    if ((await this.plans.findById(planId)) === null) {
      throw new EntityNotFoundException('Plan', planId);
    }
    await this.affordability.saveOverrides(planId, [...new Set(dto.show)], [...new Set(dto.hide)]);
  }

  private savedRule(): AffordabilityRule {
    const { settings } = authSettingsRegistry;
    return {
      tokens: this.tunables.get(settings.planModelAffordabilityTokens),
      inputShareBps: this.tunables.get(settings.planModelAffordabilityInputShareBps),
      periodDays: this.tunables.get(settings.planModelAffordabilityPeriodDays),
    };
  }

  // The subscriber's own price version decides the credit; the dearest plan on sale shows every model.
  private viewOf(
    plan: PlanWithAccess,
    onSale: readonly PlanPriceVersion[],
    prices: readonly ModelTokenPrice[],
    rule: AffordabilityRule,
  ): PlanAffordabilityView {
    const own = onSale.find((version) => version.planId === plan.id) ?? null;
    const dearest = Math.max(0, ...onSale.map((version) => version.amountMinor));
    const terms = planCreditTerms(plan, own);
    const facts = {
      monthlyBudgetMicroUsd: monthlyBudgetMicroUsd(
        terms.monthlyBaseMinor,
        terms.creditPercentBps,
        plan.monthlyProviderCostCeilingMicroUsd,
      ),
      isTopPlan: dearest > 0 && own?.amountMinor === dearest,
      show: plan.affordabilityShow ?? [],
      hide: plan.affordabilityHide ?? [],
    };
    return {
      planId: plan.id,
      name: plan.name,
      slug: plan.slug,
      monthlyBudgetMicroUsd: facts.monthlyBudgetMicroUsd,
      isTopPlan: facts.isTopPlan,
      show: [...facts.show],
      hide: [...facts.hide],
      hidden: hiddenModelsForPlan(facts, prices, rule),
    };
  }
}
