import { Injectable } from '@nestjs/common';
import { PaygSurface, UserRole } from '@claw/shared-types';

import { EntityNotFoundException } from '../../../common/errors';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { type MayStartDto } from '../dto/platform-cost.dto';
import { boughtCreditMicroUsd } from '../utilities/bought-credit.utility';
import { isCreditChargingOn } from '../utilities/credit-metering.utility';
import { CreditGrantService } from './credit-grant.service';
import { CreditPlanCeilingService } from './credit-plan-ceiling.service';

/**
 * "May this user start this work?" for a caller that takes no credit hold. Past the plan's money limit it is
 * refused with `PROVIDER_COST_BUDGET_EXCEEDED`, unless credit is charged for this user and bought credit covers
 * the expected cost. The expected cost alone never refuses a user who has room left: it is a guess, and one too high
 * would stop a small call. Administrators pass; their costs are still recorded by the platform cost route.
 */
@Injectable()
export class CreditStartGateService {
  constructor(
    private readonly ceiling: CreditPlanCeilingService,
    private readonly grants: CreditGrantService,
    private readonly settings: SystemSettingService,
    private readonly users: AuthRepository,
  ) {}

  async assertMayStart(dto: MayStartDto): Promise<void> {
    const user = await this.users.findUserById(dto.userId);
    if (user === null) {
      throw new EntityNotFoundException('User', dto.userId);
    }
    if (user.role === UserRole.ADMIN) {
      return;
    }
    const expected = BigInt(dto.expectedCostMicroUsd ?? 0);
    const reached = await this.ceiling.isReached(
      dto.userId,
      dto.provider ?? '',
      dto.surface ?? PaygSurface.CHAT,
    );
    if (reached && !(await this.boughtCreditCovers(dto.userId, expected))) {
      throw this.ceiling.refusal(dto.userId);
    }
  }

  private async boughtCreditCovers(userId: string, expected: bigint): Promise<boolean> {
    if (!(await isCreditChargingOn(this.settings, userId))) {
      return false;
    }
    const { wallet } = await this.grants.ensureCurrentPeriod(userId);
    const bought = boughtCreditMicroUsd(wallet);
    return bought > 0n && bought >= expected;
  }
}
