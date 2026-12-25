import { Injectable } from '@nestjs/common';

import { BillingIntervalKind } from '../../../generated/prisma';
import { creditFromPayment } from '../../credit/utilities/credit-conversion.utility';
import { planMoneyLimitMicroUsd } from '../../credit/utilities/plan-money-limit.utility';
import { PlanBillingRepository } from '../repositories/plan-billing.repository';
import { PlansRepository } from '../repositories/plans.repository';
import { type PlanTermsInForce } from '../types/plans.types';
import { planCreditTerms } from '../utilities/plan-credit-terms.utility';

/** The monthly credit and money limit in force for one user, for the screens. `null` = the plan has no price. */
@Injectable()
export class PlanTermsService {
  constructor(
    private readonly plans: PlansRepository,
    private readonly billing: PlanBillingRepository,
  ) {}

  async forUser(userId: string): Promise<PlanTermsInForce | null> {
    const plan =
      (await this.plans.findEffectiveForUser(userId, new Date())) ??
      (await this.plans.findDefault());
    if (plan === null) {
      return null;
    }
    const terms = planCreditTerms(
      plan,
      await this.billing.findActivePrice(plan.id, BillingIntervalKind.MONTHLY),
    );
    return terms.priceVersion === null
      ? null
      : {
          priceVersion: terms.priceVersion,
          monthlyCreditMicroUsd: creditFromPayment(terms.monthlyBaseMinor, terms.creditPercentBps),
          monthlyCostLimitMicroUsd: planMoneyLimitMicroUsd(plan),
        };
  }
}
