import { Injectable } from '@nestjs/common';
import { resolveEntitlementFeatureAccess } from '@claw/shared-entitlements';
import {
  type FeatureAccessDecision,
  FeatureAccessState,
  FeatureDenialReason,
  ProductFeature,
} from '@claw/shared-types';

import { featureAccessDenied } from '../../../common/errors/feature-access.exceptions';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import type { ActiveLivePolicy } from '../../policy/types/live-policy.types';
import { LIVE_ACCESS_RECHECK_MS } from '../constants/live-access.constants';
import { LiveEntitlementsManager } from '../managers/live-entitlements.manager';
import type {
  LiveAccessGrant,
  LiveConfigView,
  LiveEntitlementsSnapshot,
} from '../types/live-access.types';
import {
  isRecordedLengthCappedByPlan,
  livePlanLimits,
} from '../utilities/live-plan-limits.utility';

/**
 * Who may use Live & Videos (the one feature-access rule: the platform switch, and for a
 * non-administrator both the role permission and the plan state). It gates NEW work and what a
 * running session still consumes. History, events, export, delete and close never come here.
 */
@Injectable()
export class LiveAccessService {
  constructor(
    private readonly entitlements: LiveEntitlementsManager,
    private readonly policies: LivePolicyService,
  ) {}

  /** New work: asked now. 403 when refused, 503 when it cannot be asked. */
  async requireNewWork(userId: string, policy: ActiveLivePolicy): Promise<LiveAccessGrant> {
    // Closed for everyone, administrators included: no need to ask about the caller.
    if (!policy.config.featureEnabled)
      throw featureAccessDenied(FeatureDenialReason.PLATFORM_CLOSED);
    const snapshot = await this.entitlements.fresh(userId);
    this.assertAllowed(this.decide(snapshot, policy));
    await this.entitlements.assertTrialLive(userId);
    const plan = this.policies.planPolicy(policy, snapshot.planSlug);
    return {
      planSlug: snapshot.planSlug,
      limits: livePlanLimits(policy.config, plan),
      recordedLengthCappedByPlan: isRecordedLengthCappedByPlan(policy.config, plan),
    };
  }

  /**
   * What a running session may still do. The last good answer holds for at most five minutes of an
   * outage; after that this throws the 503.
   */
  async runningDecision(userId: string): Promise<FeatureAccessDecision> {
    const policy = await this.policies.active();
    if (!policy.config.featureEnabled) return this.closed();
    const snapshot = await this.entitlements.recent(userId, LIVE_ACCESS_RECHECK_MS);
    return this.decide(snapshot, policy);
  }

  async requireRunning(userId: string): Promise<void> {
    this.assertAllowed(await this.runningDecision(userId));
  }

  /** `GET /live/config`. A denied caller gets an answer; one that cannot be checked gets the 503. */
  async config(userId: string): Promise<LiveConfigView> {
    const policy = await this.policies.active();
    if (!policy.config.featureEnabled) {
      return this.view(false, this.closed(), null);
    }
    const snapshot = await this.entitlements.fresh(userId);
    const decision = this.decide(snapshot, policy);
    const plan = this.policies.planPolicy(policy, snapshot.planSlug);
    return this.view(
      !policy.config.killSwitch,
      decision,
      decision.allowed ? livePlanLimits(policy.config, plan) : null,
    );
  }

  /** The decision for an already-read answer (the administrator's per-user view). */
  decide(snapshot: LiveEntitlementsSnapshot, policy: ActiveLivePolicy): FeatureAccessDecision {
    return resolveEntitlementFeatureAccess(
      snapshot,
      ProductFeature.LIVE_VIDEOS,
      policy.config.featureEnabled,
    );
  }

  private view(
    featureAvailable: boolean,
    decision: FeatureAccessDecision,
    limits: LiveConfigView['limits'],
  ): LiveConfigView {
    return {
      featureAvailable,
      accessAllowed: decision.allowed,
      reason: decision.reason,
      limits,
    };
  }

  private closed(): FeatureAccessDecision {
    return {
      allowed: false,
      state: FeatureAccessState.HIDDEN,
      reason: FeatureDenialReason.PLATFORM_CLOSED,
    };
  }

  private assertAllowed(decision: FeatureAccessDecision): void {
    if (decision.allowed) return;
    throw featureAccessDenied(decision.reason ?? FeatureDenialReason.PLAN_HIDDEN);
  }
}
