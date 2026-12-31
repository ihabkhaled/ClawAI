import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  EntitlementsRequestError,
  hasPlanFeature,
} from '@claw/shared-entitlements';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { RESEARCH_PLAN_LOOKUP_BUDGET_MS } from '../../../common/constants/research-run-budget.constants';
import { BusinessException } from '../../../common/errors/business.exception';
import { waitAtMost } from '../../../common/utilities/wait-at-most.utility';
import { RUNTIME_CRAWL_PLAN_FEATURE } from '../../runtime-crawl/constants/runtime-crawl.constants';
import type { DeepJobUserFacts } from '../types/deep-research.types';

/** What auth-service says about a user's plan. Never throws: unreadable allows nothing. */
@Injectable()
export class DeepResearchFactsService {
  private readonly logger = new Logger(DeepResearchFactsService.name);

  constructor(@Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter) {}

  /** The check chat uses: an ended or never granted trial starts no new job (administrators pass). */
  async assertTrialLive(userId: string): Promise<void> {
    try {
      await this.entitlements.getEntitlements(userId);
    } catch (error: unknown) {
      if (error instanceof EntitlementsRequestError) {
        throw new BusinessException(error.message, error.errorCode, error.status as HttpStatus);
      }
      throw new BusinessException(
        'errors.permissions.unavailable',
        ResearchErrorCode.ENTITLEMENTS_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  async of(userId: string): Promise<DeepJobUserFacts> {
    try {
      const lookup = await waitAtMost(
        this.entitlements.getEntitlements(userId, { enforceTrial: false }),
        RESEARCH_PLAN_LOOKUP_BUDGET_MS,
      );
      if (!lookup.done) {
        throw new Error('plan lookup ran out of time');
      }
      return {
        readable: true,
        isAdmin: lookup.value.isAdmin === true,
        planSlug: lookup.value.plan?.slug ?? null,
        openTier: lookup.value.plan?.isTrial === true || lookup.value.plan?.isDefault === true,
        researchAllowed: hasPlanFeature(lookup.value, RUNTIME_CRAWL_PLAN_FEATURE),
      };
    } catch (error) {
      this.logger.warn(
        `research.deep plan unreadable: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { readable: false, isAdmin: false, planSlug: null, researchAllowed: false };
    }
  }
}
