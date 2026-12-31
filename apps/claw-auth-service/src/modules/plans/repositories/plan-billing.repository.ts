import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  BillingIntervalKind,
  type PlanFeatureKey,
  type PlanFeatureRule,
  type PlanPriceVersion,
} from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
import { upsertFeatureRuleOn } from '../utilities/feature-rule-write.utility';
import { type FeatureRuleValues } from '../types/feature-rule-values.types';
import {
  type PlanPriceShares,
  type PriceMintParams,
  type PriceSetParams,
  type PriceVersionTerms,
} from '../types/plan-interval-pricing.types';
import { toPlanMoneyColumns } from '../utilities/plan-money-columns.utility';

@Injectable()
export class PlanBillingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findActivePrice(
    planId: string,
    billingInterval: BillingIntervalKind,
  ): Promise<PlanPriceVersion | null> {
    return this.prisma.orm.public.PlanPriceVersion.where({
      activeKey: `${planId}:${billingInterval}`,
    }).first();
  }

  async findPriceById(id: string): Promise<PlanPriceVersion | null> {
    return this.prisma.orm.public.PlanPriceVersion.where({ id }).first();
  }

  async listActivePrices(): Promise<PlanPriceVersion[]> {
    return this.prisma.orm.public.PlanPriceVersion.where({ isActive: true })
      .orderBy([(version) => version.planId.asc(), (version) => version.billingInterval.asc()])
      .all();
  }

  async listPricesForPlan(planId: string): Promise<PlanPriceVersion[]> {
    return this.prisma.orm.public.PlanPriceVersion.where({ planId })
      .orderBy([(version) => version.billingInterval.asc(), (version) => version.version.desc()])
      .all();
  }

  // A price change RETIRES the previous version and inserts a new one. Historical subscriptions and invoices keep
  // pointing at the version they purchased, so a repricing can never rewrite the past.
  // One transaction for a whole price change: optionally the plan's discounts,
  // then each entry's retire-and-mint. A derived interval whose active amount
  // and currency already match is left alone (`force` false), so re-running a
  // sync never floods the history with identical versions.
  async publishPriceSet(params: PriceSetParams): Promise<PlanPriceVersion[]> {
    return this.prisma.transaction(async (tx) => {
      if (params.discounts !== undefined || params.legacyDisplay !== undefined) {
        requireRow(
          await tx.orm.public.Plan.where({ id: params.planId }).updateFirst({
            ...params.discounts,
            ...toPlanMoneyColumns(params.legacyDisplay ?? {}),
          }),
          'Plan',
        );
      }
      return PlanBillingRepository.mint(tx, params);
    });
  }

  /**
   * Saves new shares on the plan and publishes them at the prices on sale, all or nothing. The plan row is written
   * first: its lock makes a price change next to this one wait, and the prices are read after it, so neither is lost.
   */
  async publishShares(
    planId: string,
    shares: PlanPriceShares,
    createdByUserId: string,
  ): Promise<PlanPriceVersion[]> {
    return this.prisma.transaction(async (tx) => {
      requireRow(await tx.orm.public.Plan.where({ id: planId }).updateFirst(shares), 'Plan');
      const prices = await tx.orm.public.PlanPriceVersion.where({ planId, isActive: true })
        .select('billingInterval', 'currency', 'amountMinor')
        .all();
      const entries = prices.map((price) => ({ ...price, force: false }));
      return PlanBillingRepository.mint(tx, { planId, entries, createdByUserId });
    });
  }

  private static async mint(
    tx: PrismaSession,
    params: PriceMintParams,
  ): Promise<PlanPriceVersion[]> {
    const terms = await PlanBillingRepository.termsToPublish(tx, params);
    const minted: PlanPriceVersion[] = [];
    for (const entry of params.entries) {
      const activeKey = `${params.planId}:${entry.billingInterval}`;
      const previous = await tx.orm.public.PlanPriceVersion.where({ activeKey }).first();
      if (
        !entry.force &&
        previous !== null &&
        previous.amountMinor === entry.amountMinor &&
        previous.currency === entry.currency &&
        previous.creditPercentBps === terms.creditPercentBps &&
        previous.costLimitPercentBps === terms.costLimitPercentBps &&
        previous.monthlyBaseMinor === terms.monthlyBaseMinor
      ) {
        continue;
      }
      if (previous !== null) {
        requireRow(
          await tx.orm.public.PlanPriceVersion.where({ id: previous.id }).updateFirst({
            isActive: false,
            activeKey: null,
            retiredAt: new Date(),
          }),
          'PlanPriceVersion',
        );
      }
      minted.push(
        await tx.orm.public.PlanPriceVersion.create({
          planId: params.planId,
          billingInterval: entry.billingInterval,
          currency: entry.currency,
          amountMinor: entry.amountMinor,
          ...terms,
          version: (previous?.version ?? 0) + 1,
          isActive: true,
          activeKey,
          createdByUserId: params.createdByUserId,
        }),
      );
    }
    return minted;
  }

  /** The shares and monthly price every version of this publication is frozen with. */
  private static async termsToPublish(
    tx: PrismaSession,
    { planId, entries }: PriceMintParams,
  ): Promise<PriceVersionTerms> {
    const plan = requireRow(
      await tx.orm.public.Plan.where({ id: planId })
        .select('paygCreditPercentBps', 'costLimitPercentBps')
        .first(),
      'Plan',
    );
    const monthly =
      entries.find((entry) => entry.billingInterval === BillingIntervalKind.MONTHLY) ??
      (await tx.orm.public.PlanPriceVersion.where({
        activeKey: `${planId}:${BillingIntervalKind.MONTHLY}`,
      }).first());
    return {
      creditPercentBps: plan.paygCreditPercentBps,
      costLimitPercentBps: plan.costLimitPercentBps,
      monthlyBaseMinor: monthly?.amountMinor ?? 0,
    };
  }

  async listFeatureRules(planId: string): Promise<PlanFeatureRule[]> {
    return this.prisma.orm.public.PlanFeatureRule.where({ planId }).all();
  }

  async upsertFeatureRule(
    planId: string,
    feature: PlanFeatureKey,
    rule: FeatureRuleValues,
  ): Promise<void> {
    await upsertFeatureRuleOn(this.prisma, planId, feature, rule);
  }

  async findFeatureRule(planId: string, feature: PlanFeatureKey): Promise<PlanFeatureRule | null> {
    return this.prisma.orm.public.PlanFeatureRule.where({ planId, feature }).first();
  }
}
