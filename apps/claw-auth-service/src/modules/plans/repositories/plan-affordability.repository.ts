import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { BillingIntervalKind, type PlanPriceVersion } from '../../../generated/prisma';

@Injectable()
export class PlanAffordabilityRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The monthly prices on sale for plans a person can be on now, trials left out. */
  async listOnSaleMonthly(): Promise<PlanPriceVersion[]> {
    return this.prisma.orm.public.PlanPriceVersion.where({
      isActive: true,
      billingInterval: BillingIntervalKind.MONTHLY,
    })
      .where((version) =>
        version.plan.some({ isActive: true, isTrial: false, lifecycleStatus: 'ACTIVE' }),
      )
      .all();
  }

  async saveOverrides(planId: string, show: string[], hide: string[]): Promise<void> {
    requireRow(
      await this.prisma.orm.public.Plan.where({ id: planId }).updateFirst({
        affordabilityShow: show,
        affordabilityHide: hide,
      }),
      'Plan',
    );
  }
}
