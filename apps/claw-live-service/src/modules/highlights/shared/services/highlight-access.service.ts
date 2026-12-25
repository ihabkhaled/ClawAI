import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  resolveEntitlementFeatureAccess,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import {
  FeatureDenialReason,
  type HighlightPolicyConfig,
  ProductFeature,
} from '@claw/shared-types';

import { assertTrialLive } from '../../../../common/utilities/assert-trial-live.utility';
import {
  featureAccessDenied,
  FeatureAccessUnavailableException,
} from '../../../../common/errors/feature-access.exceptions';
import { highlightQuotaForPlan } from '../../contracts/utilities/highlight-token-room.utility';
import { HIGHLIGHT_ADMIN_PLAN_SLUG } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { ActiveHighlightPolicy } from '../../contracts/types/highlight-policy.types';
import type { HighlightCallerAccess } from '../types/highlight-access.types';

/**
 * Who may start new Highlight work: the one feature-access rule, with `featureEnabled` and the kill
 * switch as the platform switch. HIGHLIGHTS_USE and the plan state are both needed for a
 * non-administrator. A user's own reads, downloads, deletes, upload cancels and channel
 * disconnects never come here. The account service is asked every time, and when it cannot be
 * asked the answer is a 503: never a 403, never a default plan.
 */
@Injectable()
export class HighlightAccessService {
  private readonly logger = new Logger(HighlightAccessService.name);

  constructor(
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  featureAvailable(config: HighlightPolicyConfig): boolean {
    return config.featureEnabled && !config.killSwitch;
  }

  /** Throws when the policy is missing or invalid. */
  requireActivePolicy(): Promise<ActiveHighlightPolicy> {
    return this.policy.active();
  }

  /** New work: the caller with their plan, or a 403 with the contract's code. */
  async requireNewWork(
    userId: string,
    options: { alreadyQueued?: boolean } = {},
  ): Promise<HighlightCallerAccess> {
    const active = await this.requireActivePolicy();
    // Closed for everyone, administrators included: no need to ask about the caller.
    if (!this.featureAvailable(active.config)) {
      throw featureAccessDenied(FeatureDenialReason.PLATFORM_CLOSED);
    }
    const caller = await this.callerAccess(userId, active);
    if (!caller.decision.allowed) {
      throw featureAccessDenied(caller.decision.reason ?? FeatureDenialReason.PLAN_HIDDEN);
    }
    // Something scheduled before the trial ended still goes out.
    if (options.alreadyQueued !== true) await assertTrialLive(this.entitlements, userId);
    return caller;
  }

  /** The caller's plan and decision, allowed or not (config and the administrator's view). */
  async callerAccess(
    userId: string,
    active: ActiveHighlightPolicy,
  ): Promise<HighlightCallerAccess> {
    const found = await this.lookup(userId);
    const planSlug = found.plan?.slug ?? (found.isAdmin ? HIGHLIGHT_ADMIN_PLAN_SLUG : null);
    return {
      policy: active,
      planSlug,
      plan: this.policy.planPolicy(active.config, planSlug),
      isAdmin: found.isAdmin,
      tokenQuota: found.quota ? highlightQuotaForPlan(found.plan?.slug, found.quota) : null,
      decision: resolveEntitlementFeatureAccess(
        found,
        ProductFeature.HIGHLIGHTS,
        this.featureAvailable(active.config),
      ),
    };
  }

  private async lookup(userId: string): Promise<UserEntitlements> {
    try {
      // Role and plan state are not billing state: an ended trial must not read as an outage.
      const found = await this.entitlements.getEntitlements(userId, { enforceTrial: false });
      if (!Array.isArray(found.permissions)) throw new Error('unreadable entitlements answer');
      return found;
    } catch {
      this.logger.warn(`access lookup failed for user ${userId}; refusing`);
      throw new FeatureAccessUnavailableException();
    }
  }
}
