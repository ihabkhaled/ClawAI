import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  BillingIntervalKind,
  type PlanFeatureKey,
  type PlanFeatureRule,
  type PlanPriceVersion,
  type Prisma,
} from '../../../generated/prisma';
import { upsertFeatureRuleOn } from '../utilities/feature-rule-write.utility';
import { type FeatureRuleValues } from '../types/feature-rule-values.types';
import {
  type PlanPriceShares,
  type PriceMintParams,
  type PriceSetParams,
  type PriceVersionTerms,
} from '../types/plan-interval-pricing.types';

@Injectable()
export class PlanBillingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findActivePrice(
    planId: string,
    billingInterval: BillingIntervalKind,
  ): Promise<PlanPriceVersion | null> {
    return this.prisma.planPriceVersion.findUnique({
      where: { activeKey: `${planId}:${billingInterval}` },
    });
  }

  async findPriceById(id: string): Promise<PlanPriceVersion | null> {
    return this.prisma.planPriceVersion.findUnique({ where: { id } });
  }

  async listActivePrices(): Promise<PlanPriceVersion[]> {
    return this.prisma.planPriceVersion.findMany({
      where: { isActive: true },
      orderBy: [{ planId: 'asc' }, { billingInterval: 'asc' }],
    });
  }

  async listPricesForPlan(planId: string): Promise<PlanPriceVersion[]> {
    return this.prisma.planPriceVersion.findMany({
      where: { planId },
      orderBy: [{ billingInterval: 'asc' }, { version: 'desc' }],
    });
  }

  // A price change RETIRES the previous version and inserts a new one. Historical subscriptions and invoices keep
  // pointing at the version they purchased, so a repricing can never rewrite the past.
  // One transaction for a whole price change: optionally the plan's discounts,
  // then each entry's retire-and-mint. A derived interval whose active amount
  // and currency already match is left alone (`force` false), so re-running a
  // sync never floods the history with identical versions.
  async publishPriceSet(params: PriceSetParams): Promise<PlanPriceVersion[]> {
    return this.prisma.$transaction(async (tx) => {
      if (params.discounts !== undefined || params.legacyDisplay !== undefined) {
        await tx.plan.update({
          where: { id: params.planId },
          data: { ...params.discounts, ...params.legacyDisplay },
        });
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
    return this.prisma.$transaction(async (tx) => {
      await tx.plan.update({ where: { id: planId }, data: shares });
      const prices = await tx.planPriceVersion.findMany({
        where: { planId, isActive: true },
        select: { billingInterval: true, currency: true, amountMinor: true },
      });
      const entries = prices.map((price) => ({ ...price, force: false }));
      return PlanBillingRepository.mint(tx, { planId, entries, createdByUserId });
    });
  }

  private static async mint(
    tx: Prisma.TransactionClient,
    params: PriceMintParams,
  ): Promise<PlanPriceVersion[]> {
    const terms = await PlanBillingRepository.termsToPublish(tx, params);
    const minted: PlanPriceVersion[] = [];
    for (const entry of params.entries) {
      const activeKey = `${params.planId}:${entry.billingInterval}`;
      const previous = await tx.planPriceVersion.findUnique({ where: { activeKey } });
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
        await tx.planPriceVersion.update({
          where: { id: previous.id },
          data: { isActive: false, activeKey: null, retiredAt: new Date() },
        });
      }
      minted.push(
        await tx.planPriceVersion.create({
          data: {
            planId: params.planId,
            billingInterval: entry.billingInterval,
            currency: entry.currency,
            amountMinor: entry.amountMinor,
            ...terms,
            version: (previous?.version ?? 0) + 1,
            isActive: true,
            activeKey,
            createdByUserId: params.createdByUserId,
          },
        }),
      );
    }
    return minted;
  }

  /** The shares and monthly price every version of this publication is frozen with. */
  private static async termsToPublish(
    tx: Prisma.TransactionClient,
    { planId, entries }: PriceMintParams,
  ): Promise<PriceVersionTerms> {
    const plan = await tx.plan.findUniqueOrThrow({
      where: { id: planId },
      select: { paygCreditPercentBps: true, costLimitPercentBps: true },
    });
    const monthly =
      entries.find((entry) => entry.billingInterval === BillingIntervalKind.MONTHLY) ??
      (await tx.planPriceVersion.findUnique({
        where: { activeKey: `${planId}:${BillingIntervalKind.MONTHLY}` },
      }));
    return {
      creditPercentBps: plan.paygCreditPercentBps,
      costLimitPercentBps: plan.costLimitPercentBps,
      monthlyBaseMinor: monthly?.amountMinor ?? 0,
    };
  }

  async listFeatureRules(planId: string): Promise<PlanFeatureRule[]> {
    return this.prisma.planFeatureRule.findMany({ where: { planId } });
  }

  async upsertFeatureRule(
    planId: string,
    feature: PlanFeatureKey,
    rule: FeatureRuleValues,
  ): Promise<void> {
    await upsertFeatureRuleOn(this.prisma, planId, feature, rule);
  }

  async findFeatureRule(planId: string, feature: PlanFeatureKey): Promise<PlanFeatureRule | null> {
    return this.prisma.planFeatureRule.findUnique({
      where: { planId_feature: { planId, feature } },
    });
  }
}
