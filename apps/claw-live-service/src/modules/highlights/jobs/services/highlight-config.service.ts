import { Injectable } from '@nestjs/common';
import {
  type HighlightConfigResponse,
  HighlightErrorCode,
  type HighlightPolicyConfig,
  Locale,
} from '@claw/shared-types';

import { HIGHLIGHT_CATEGORY_PACKS } from '../../contracts/constants/highlight-category.constants';
import { HIGHLIGHT_RIGHTS_VERSION } from '../../contracts/constants/highlight-policy.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import type { HighlightApprovalDefaults } from '../types/highlight-job-view.types';
import { highlightUsageWindow } from '../utilities/highlight-admission.utility';
import {
  toHighlightLimits,
  unavailableHighlightConfig,
} from '../utilities/highlight-config.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import type { HighlightCallerAccess } from '../../shared/types/highlight-access.types';
import { FeatureAccessUnavailableException } from '../../../../common/errors/feature-access.exceptions';
import { HighlightYoutubeStatusService } from './highlight-youtube-status.service';

/**
 * `GET /highlights/config`. It answers in every state: feature off, access refused (`accessAllowed`
 * and `reason`), and even when the policy or the account service cannot be read, where it says the
 * feature is not available and why.
 */
@Injectable()
export class HighlightConfigService {
  constructor(
    private readonly access: HighlightAccessService,
    private readonly jobs: HighlightJobRepository,
    private readonly youtube: HighlightYoutubeStatusService,
  ) {}

  async config(userId: string): Promise<HighlightConfigResponse> {
    try {
      return await this.build(userId);
    } catch (error: unknown) {
      if (error instanceof FeatureAccessUnavailableException) {
        return unavailableHighlightConfig(HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE);
      }
      if (!(error instanceof HighlightError)) throw error;
      return unavailableHighlightConfig(error.code);
    }
  }

  private async build(userId: string): Promise<HighlightConfigResponse> {
    const active = await this.access.requireActivePolicy();
    const caller = await this.access.callerAccess(userId, active);
    const { plan, planSlug, decision } = caller;
    const featureAvailable = this.access.featureAvailable(active.config);
    const [used, youtubeUpload] = await Promise.all([
      this.jobs.monthlyJobsSince(userId, highlightUsageWindow(new Date()).monthStart),
      this.youtube.availability(userId, null),
    ]);
    return {
      featureAvailable,
      planAllowed: this.planAllowed(caller),
      accessAllowed: decision.allowed,
      reason: decision.reason,
      refusal: this.refusal(featureAvailable, caller),
      policyVersion: active.version,
      limits: toHighlightLimits(active.config, plan, used, planSlug),
      categoryPacks: HIGHLIGHT_CATEGORY_PACKS.map((view) => ({
        pack: view.pack,
        categories: [...view.categories],
      })),
      languages: Object.values(Locale),
      rightsVersion: HIGHLIGHT_RIGHTS_VERSION,
      youtubeUpload,
      ...this.approvals(active.config),
    };
  }

  /** Whether this caller may create a job: access, and a plan row that does not refuse it. */
  private planAllowed({ decision, plan, isAdmin }: HighlightCallerAccess): boolean {
    return decision.allowed && (plan.enabled || isAdmin);
  }

  private refusal(
    featureAvailable: boolean,
    caller: HighlightCallerAccess,
  ): HighlightErrorCode | null {
    if (!featureAvailable) return HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED;
    return this.planAllowed(caller) ? null : HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED;
  }

  private approvals(config: HighlightPolicyConfig): HighlightApprovalDefaults {
    return {
      defaultApprovedMaxMicroUsd: config.defaultApprovedMaxMicroUsd,
      maxApprovedMaxMicroUsd: config.maxApprovedMaxMicroUsd,
    };
  }
}
