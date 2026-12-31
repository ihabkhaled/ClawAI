import { Injectable, Logger } from '@nestjs/common';
import { ALL_MODELS_HIDDEN_KEY } from '@claw/shared-constants';
import { CachedSettingsReader } from '@claw/shared-settings';

import { EntityNotFoundException } from '../../../common/errors';
import { PlanModelAccessMode, type PlanPriceVersion } from '../../../generated/prisma';
import { ConnectorPolicyClient } from '../../credit/clients/connector-policy.client';
import { isMeteredProvider } from '../../credit/utilities/payg-classification.utility';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { ModelTokenPriceClient } from '../clients/model-token-price.client';
import { PlanAffordabilityRepository } from '../repositories/plan-affordability.repository';
import { PlansRepository } from '../repositories/plans.repository';
import { type AffordabilityOverridesDto } from '../dto/plan-affordability.dto';
import {
  type AffordabilityPlanFacts,
  type AffordabilityPreview,
  type AffordabilityRule,
  type CreditModelAccess,
  type ModelTokenPrice,
  type PlanAffordabilityView,
} from '../types/plan-affordability.types';
import { type PlanWithAccess } from '../types/plans.types';
import {
  creditUnlockedModels,
  hiddenModelsForPlan,
  isUndecidedWithoutPrices,
  modelKeysOf,
  modelsShownByBoughtCredit,
  monthlyBudgetMicroUsd,
} from '../utilities/plan-affordability.utility';
import { planCreditTerms } from '../utilities/plan-credit-terms.utility';

/** Which models each plan can afford (ADR-350). Computed on read, never stored. */
@Injectable()
export class PlanAffordabilityService {
  private readonly logger = new Logger(PlanAffordabilityService.name);

  constructor(
    private readonly tunables: CachedSettingsReader,
    private readonly prices: ModelTokenPriceClient,
    private readonly affordability: PlanAffordabilityRepository,
    private readonly plans: PlansRepository,
    private readonly policy: ConnectorPolicyClient,
  ) {}

  /**
   * What one user's credit decides now: the models the plan's credit plus the credit they bought cannot pay for are
   * hidden, and models outside the plan's cost classes that bought credit does pay for are opened.
   * `readBoughtCredit` answers 0 when the wallet cannot be read. With no price list every model is hidden from a
   * plan the prices would decide, because what it can afford is unknown.
   */
  async accessFor(
    plan: PlanWithAccess,
    readBoughtCredit: () => Promise<bigint>,
  ): Promise<CreditModelAccess> {
    const { planModelAffordabilityEnabled } = authSettingsRegistry.settings;
    if (!this.tunables.get(planModelAffordabilityEnabled)) {
      return { hiddenModels: [], creditUnlockedModels: [] };
    }
    const [prices, onSale, bought] = await Promise.all([
      this.prices.list(),
      this.affordability.listOnSaleMonthly(),
      readBoughtCredit(),
    ]);
    const facts = { ...this.factsOf(plan, onSale), boughtCreditMicroUsd: Number(bought) };
    if (prices === null && isUndecidedWithoutPrices(facts)) {
      this.logger.error(`accessFor: no price list, every model hidden for plan ${plan.id}`);
      return { hiddenModels: [ALL_MODELS_HIDDEN_KEY], creditUnlockedModels: [] };
    }
    return this.decide(facts, prices ?? [], this.savedRule());
  }

  private async decide(
    facts: AffordabilityPlanFacts,
    prices: readonly ModelTokenPrice[],
    rule: AffordabilityRule,
  ): Promise<CreditModelAccess> {
    const shownAgain = await this.chargedOnly(modelsShownByBoughtCredit(facts, prices, rule));
    const shown = new Set(modelKeysOf(shownAgain));
    const outsideClasses = await this.chargedOnly(creditUnlockedModels(facts, prices, rule));
    const withoutCredit = modelKeysOf(
      hiddenModelsForPlan({ ...facts, boughtCreditMicroUsd: 0 }, prices, rule),
    );
    return {
      hiddenModels: withoutCredit.filter((key) => !shown.has(key)),
      creditUnlockedModels: [...new Set([...shown, ...modelKeysOf(outsideClasses)])],
    };
  }

  /** Bought credit opens nothing on a provider whose calls never charge it (exempt or not metered). */
  private async chargedOnly(models: ModelTokenPrice[]): Promise<ModelTokenPrice[]> {
    if (models.length === 0) {
      return models;
    }
    const policy = await this.policy.getPolicy();
    return models.filter(({ provider }) =>
      isMeteredProvider(provider, policy, ConnectorPolicyClient.defaultForProvider(provider)),
    );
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
  private factsOf(
    plan: PlanWithAccess,
    onSale: readonly PlanPriceVersion[],
  ): AffordabilityPlanFacts {
    const own = onSale.find((version) => version.planId === plan.id) ?? null;
    const dearest = Math.max(0, ...onSale.map((version) => version.amountMinor));
    const terms = planCreditTerms(plan, own);
    return {
      monthlyBudgetMicroUsd: monthlyBudgetMicroUsd(
        terms.monthlyBaseMinor,
        terms.creditPercentBps,
        plan.monthlyProviderCostCeilingMicroUsd,
      ),
      isTopPlan: dearest > 0 && own?.amountMinor === dearest,
      show: plan.affordabilityShow ?? [],
      hide: plan.affordabilityHide ?? [],
      boughtCreditMicroUsd: 0,
      allowedCostClasses:
        plan.modelAccessMode === PlanModelAccessMode.ALLOW_COST_CLASSES
          ? plan.allowedCostClasses
          : null,
    };
  }

  private viewOf(
    plan: PlanWithAccess,
    onSale: readonly PlanPriceVersion[],
    prices: readonly ModelTokenPrice[],
    rule: AffordabilityRule,
  ): PlanAffordabilityView {
    const facts = this.factsOf(plan, onSale);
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
