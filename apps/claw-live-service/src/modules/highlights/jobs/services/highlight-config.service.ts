import { Injectable } from '@nestjs/common';
import {
  type HighlightConfigResponse,
  HighlightErrorCode,
  type HighlightPlanPolicy,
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
import { HighlightAccessService } from './highlight-access.service';
import { HighlightYoutubeStatusService } from './highlight-youtube-status.service';

/**
 * `GET /highlights/config`. It answers in every state: feature off, plan off, and even when the
 * policy or the plan lookup fails, where it says the feature is not available and why.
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
      if (!(error instanceof HighlightError)) throw error;
      return unavailableHighlightConfig(error.code);
    }
  }

  private async build(userId: string): Promise<HighlightConfigResponse> {
    const active = await this.access.requireActivePolicy();
    const { plan, planSlug } = await this.access.callerPlan(userId, active);
    const featureAvailable = this.access.featureAvailable(active.config);
    const [used, youtubeUpload] = await Promise.all([
      this.jobs.monthlyJobsSince(userId, highlightUsageWindow(new Date()).monthStart),
      this.youtube.availability(userId, null),
    ]);
    return {
      featureAvailable,
      planAllowed: featureAvailable && plan.enabled,
      refusal: this.refusal(featureAvailable, plan),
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

  private refusal(featureAvailable: boolean, plan: HighlightPlanPolicy): HighlightErrorCode | null {
    if (!featureAvailable) return HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED;
    return plan.enabled ? null : HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED;
  }

  private approvals(config: HighlightPolicyConfig): HighlightApprovalDefaults {
    return {
      defaultApprovedMaxMicroUsd: config.defaultApprovedMaxMicroUsd,
      maxApprovedMaxMicroUsd: config.maxApprovedMaxMicroUsd,
    };
  }
}
