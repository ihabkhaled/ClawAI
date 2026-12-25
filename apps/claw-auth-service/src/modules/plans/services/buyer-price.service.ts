import { Injectable, Logger } from '@nestjs/common';

import { type BillingIntervalKind, type PlanPriceVersion } from '../../../generated/prisma';
import { BuyerPriceRepository } from '../repositories/buyer-price.repository';
import { type PaidPlanTerm } from '../types/buyer-price.types';
import { type PlanPriceVersionView } from '../types/plan-catalog.types';
import { toPriceVersionView } from '../utilities/plan-catalog.utility';

/**
 * The price one buyer is charged for a new term.
 *
 * Somebody whose bought term of the plan is still running pays what they paid until the price change mail
 * was sent to them; then they pay the price that mail named. Everybody else pays the price on sale.
 */
@Injectable()
export class BuyerPriceService {
  private readonly logger = new Logger(BuyerPriceService.name);

  constructor(private readonly repository: BuyerPriceRepository) {}

  async findPrice(
    planId: string,
    interval: BillingIntervalKind,
    buyerUserId?: string,
  ): Promise<PlanPriceVersionView | null> {
    const onSale = await this.repository.findOnSale(planId, interval);
    if (onSale === null) {
      return null;
    }
    const price =
      buyerUserId === undefined ? onSale : await this.priceFor(buyerUserId, onSale, new Date());
    if (price.id !== onSale.id) {
      this.logger.log(
        `findPrice: user=${String(buyerUserId)} keeps version=${price.id}, on sale=${onSale.id}`,
      );
    }
    return toPriceVersionView(price);
  }

  /** The versions this buyer pays instead of those on sale; empty for most users. */
  async keptPrices(userId: string): Promise<PlanPriceVersionView[]> {
    const now = new Date();
    const planIds = await this.repository.findRunningPaidPlanIds(userId, now);
    if (planIds.length === 0) {
      return [];
    }
    const onSale = await this.repository.listOnSale(planIds);
    const kept = await Promise.all(
      onSale.map(async (entry) => {
        const price = await this.priceFor(userId, entry, now);
        return price.id === entry.id ? [] : [toPriceVersionView(price)];
      }),
    );
    return kept.flat();
  }

  private async priceFor(
    userId: string,
    onSale: PlanPriceVersion,
    now: Date,
  ): Promise<PlanPriceVersion> {
    const { planId, billingInterval, currency } = onSale;
    const term = await this.repository.findRunningPaidTerm(userId, planId, now);
    const paid = term === null ? null : await this.paidVersion(term, onSale);
    // Only a rise in the same currency is a change the mail speaks of.
    if (paid?.currency !== currency || paid.amountMinor >= onSale.amountMinor) {
      return onSale;
    }
    const told = await this.repository.findTold(userId, planId, billingInterval, currency);
    if (told === null || told.amountMinor <= paid.amountMinor) {
      return paid;
    }
    return told.amountMinor >= onSale.amountMinor ? onSale : told;
  }

  /**
   * What the term was bought at, for the length now asked for. For another length than the one bought (or a
   * term recorded without a version) it is the lowest price on sale since: no mail named that length.
   */
  private paidVersion(
    term: PaidPlanTerm,
    onSale: PlanPriceVersion,
  ): Promise<PlanPriceVersion | null> | PlanPriceVersion {
    if (term.version?.billingInterval === onSale.billingInterval) {
      return term.version;
    }
    // Bought at a price still on sale: nothing has changed for this buyer.
    if (term.version?.isActive === true) {
      return onSale;
    }
    return this.repository.findCheapestSince(
      onSale.planId,
      onSale.billingInterval,
      onSale.currency,
      term.version?.effectiveFrom ?? term.startsAt,
    );
  }
}
