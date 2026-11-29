import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENTITLEMENTS_ADAPTER, type EntitlementsAdapter } from '@claw/shared-entitlements';
import { HighlightErrorCode, type HighlightPolicyConfig } from '@claw/shared-types';

import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { ActiveHighlightPolicy } from '../../contracts/types/highlight-policy.types';
import { highlightCallerPlanSlug } from '../../shared/utilities/highlight-plan-slug.utility';
import type { HighlightCallerPlan } from '../types/highlight-job-requests.types';

/**
 * The feature gate (lead decisions 2026-11-29). `featureEnabled: false` or the kill switch refuses
 * NEW work only; a user's own reads, downloads and deletes never come here. A plan that is not
 * enabled refuses creating a job only. HIGHLIGHTS_USE alone never opens the feature.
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

  async requireNewWork(): Promise<ActiveHighlightPolicy> {
    const active = await this.requireActivePolicy();
    if (!this.featureAvailable(active.config)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED);
    }
    return active;
  }

  async callerPlan(userId: string, active: ActiveHighlightPolicy): Promise<HighlightCallerPlan> {
    const planSlug = await highlightCallerPlanSlug(this.entitlements, userId, this.logger);
    return { policy: active, planSlug, plan: this.policy.planPolicy(active.config, planSlug) };
  }
}
