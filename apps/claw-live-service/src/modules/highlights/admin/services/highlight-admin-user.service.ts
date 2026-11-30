import { Injectable } from '@nestjs/common';
import type { HighlightAdminUserUsage } from '@claw/shared-types';

import { FeatureAccessUnavailableException } from '../../../../common/errors/feature-access.exceptions';
import { HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY } from '../../contracts/constants/highlight-policy.constants';
import type { ActiveHighlightPolicy } from '../../contracts/types/highlight-policy.types';
import { HighlightJobRepository } from '../../jobs/repositories/highlight-job.repository';
import { highlightUsageWindow } from '../../jobs/utilities/highlight-admission.utility';
import { toHighlightLimits } from '../../jobs/utilities/highlight-config.utility';
import { HighlightProbeQuotaRepository } from '../../media/repositories/highlight-probe-quota.repository';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HIGHLIGHT_ADMIN_UNKNOWN_PLAN } from '../constants/highlight-admin.constants';
import { HighlightAdminUserRepository } from '../repositories/highlight-admin-user.repository';
import type { HighlightAdminUserPlan } from '../types/highlight-admin.types';
import { toHighlightAdminJobView } from '../utilities/highlight-admin-view.utility';

/** The administrator's look at one user's use of Highlight Studio. Works with the feature off. */
@Injectable()
export class HighlightAdminUserService {
  constructor(
    private readonly repository: HighlightAdminUserRepository,
    private readonly jobs: HighlightJobRepository,
    private readonly probes: HighlightProbeQuotaRepository,
    private readonly access: HighlightAccessService,
  ) {}

  async usage(userId: string, now: Date = new Date()): Promise<HighlightAdminUserUsage> {
    const active = await this.access.requireActivePolicy();
    const { monthStart } = highlightUsageWindow(now);
    const [used, counts, probesToday] = await Promise.all([
      this.jobs.monthlyJobsSince(userId, monthStart),
      this.repository.counts(userId, now, monthStart),
      this.probes.probesOn(userId, now.toISOString().slice(0, 10)),
    ]);
    return {
      userId,
      ...(await this.plan(userId, active, used)),
      jobsUsedThisMonth: used,
      jobsLast24Hours: counts.jobsLast24Hours,
      activeJobs: counts.activeJobs,
      storedClipBytes: Number(counts.storedClipBytes),
      probesToday,
      probesPerDay: active.config.probesPerUserPerDay ?? HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY,
      platformCostThisMonthMicroUsd: Number(counts.platformCostThisMonthMicroUsd),
      recentJobs: counts.recentJobs.map(toHighlightAdminJobView),
    };
  }

  private async plan(
    userId: string,
    active: ActiveHighlightPolicy,
    jobsUsedThisMonth: number,
  ): Promise<HighlightAdminUserPlan> {
    try {
      const caller = await this.access.callerAccess(userId, active);
      return {
        planKnown: true,
        planSlug: caller.planSlug,
        accessAllowed: caller.decision.allowed,
        reason: caller.decision.reason,
        limits: toHighlightLimits(active.config, caller.plan, jobsUsedThisMonth, caller.planSlug),
      };
    } catch (error: unknown) {
      if (!(error instanceof FeatureAccessUnavailableException)) throw error;
      return HIGHLIGHT_ADMIN_UNKNOWN_PLAN;
    }
  }
}
