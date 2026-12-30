import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { BillingIntervalKind, type PlanPriceVersion } from '../../../generated/prisma';

@Injectable()
export class PlanAffordabilityRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The monthly prices on sale for plans a person can be on now, trials left out. */
  listOnSaleMonthly(): Promise<PlanPriceVersion[]> {
    return this.prisma.planPriceVersion.findMany({
      where: {
        isActive: true,
        billingInterval: BillingIntervalKind.MONTHLY,
        plan: { isActive: true, isTrial: false, lifecycleStatus: 'ACTIVE' },
      },
    });
  }

  async saveOverrides(planId: string, show: string[], hide: string[]): Promise<void> {
    await this.prisma.plan.update({
      where: { id: planId },
      data: { affordabilityShow: show, affordabilityHide: hide },
    });
  }
}
