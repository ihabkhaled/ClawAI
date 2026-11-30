import { Injectable } from '@nestjs/common';

import { LiveEntitlementsManager } from '../../access/managers/live-entitlements.manager';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import { type ActiveLivePolicy, type LivePlanPolicy } from '../../policy/types/live-policy.types';
import { LIVE_PLAN_CACHE_MS } from '../constants/live-billing.constants';

/**
 * The caller's plan for pricing, from the same entitlements answer the access gate uses (at most a
 * minute old, or the last good one for five minutes of an outage). An unknown plan is NEVER the
 * policy's default plan: it throws, and billing settles nothing until the plan is known.
 */
@Injectable()
export class LivePlanResolverManager {
  constructor(
    private readonly entitlements: LiveEntitlementsManager,
    private readonly policies: LivePolicyService,
  ) {}

  /** Null only for a user who really has no plan. */
  async planSlug(userId: string): Promise<string | null> {
    return (await this.entitlements.recent(userId, LIVE_PLAN_CACHE_MS)).planSlug;
  }

  async planPolicy(policy: ActiveLivePolicy, userId: string): Promise<LivePlanPolicy> {
    return this.policies.planPolicy(policy, await this.planSlug(userId));
  }
}
