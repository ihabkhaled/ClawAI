import { Injectable } from '@nestjs/common';

import { FeatureAccessUnavailableException } from '../../../common/errors/feature-access.exceptions';
import { LiveEntitlementsManager } from '../../access/managers/live-entitlements.manager';
import { LiveAccessService } from '../../access/services/live-access.service';
import { livePlanLimits } from '../../access/utilities/live-plan-limits.utility';
import { liveUsageMonth } from '../../billing/utilities/live-billing.utility';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import { ADMIN_UNKNOWN_PLAN } from '../constants/admin.constants';
import { AdminUserUsageRepository } from '../repositories/admin-user-usage.repository';
import type { AdminUserPlanFacts, LiveAdminUserUsageView } from '../types/admin-user-usage.types';

/** The administrator's look at one user's Live usage. It works with the feature off. */
@Injectable()
export class AdminUserUsageService {
  constructor(
    private readonly repository: AdminUserUsageRepository,
    private readonly entitlements: LiveEntitlementsManager,
    private readonly access: LiveAccessService,
    private readonly policies: LivePolicyService,
  ) {}

  async usage(userId: string): Promise<LiveAdminUserUsageView> {
    const month = liveUsageMonth(new Date());
    const [plan, months, charged, openSessions] = await Promise.all([
      this.planFacts(userId),
      this.repository.months(userId),
      this.repository.chargedSince(userId, new Date(`${month}-01T00:00:00Z`)),
      this.repository.countOpenSessions(userId),
    ]);
    return {
      userId,
      ...plan,
      openSessions,
      month,
      chargedMicroUsdThisMonth: Number(charged),
      months,
    };
  }

  private async planFacts(userId: string): Promise<AdminUserPlanFacts> {
    const policy = await this.policies.active();
    try {
      const snapshot = await this.entitlements.fresh(userId);
      const decision = this.access.decide(snapshot, policy);
      const row = this.policies.planPolicy(policy, snapshot.planSlug);
      return {
        planKnown: true,
        planSlug: snapshot.planSlug,
        accessAllowed: decision.allowed,
        reason: decision.reason,
        limits: {
          freeSecondsPerMonth: row.freeSecondsPerMonth,
          paidMicroUsdPerMinute: row.paidMicroUsdPerMinute,
          ...livePlanLimits(policy.config, row),
        },
      };
    } catch (error: unknown) {
      if (!(error instanceof FeatureAccessUnavailableException)) throw error;
      return ADMIN_UNKNOWN_PLAN;
    }
  }
}
