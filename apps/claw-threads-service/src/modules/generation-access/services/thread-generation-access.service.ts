import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  resolveEntitlementFeatureAccess,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import { FeatureDenialReason, ProductFeature } from '@claw/shared-types';

import { THREAD_GENERATION_PLATFORM_OPEN } from '../constants/generation-access.constants';
import {
  generationAccessUnavailableError,
  generationDeniedError,
} from '../utilities/generation-access-refusal.utility';

/**
 * The one gate of this service for NEW generated content (ADR-242): the role grants it AND the
 * plan enables it, or the caller is an administrator. Every path that makes a model write for a
 * Thread calls it before its first write.
 *
 * Never call it for reading, for community interaction, for an owner handling what they already
 * made, or for moderation: those stay open when generation is off and when auth is down.
 */
@Injectable()
export class ThreadGenerationAccessService {
  private readonly logger = new Logger(ThreadGenerationAccessService.name);

  constructor(@Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter) {}

  /** Throws a coded 403 or 503; otherwise answers the entitlements it decided on. */
  async assertCanGenerate(ownerId: string): Promise<UserEntitlements> {
    const entitlements = await this.load(ownerId);
    const decision = resolveEntitlementFeatureAccess(
      entitlements,
      ProductFeature.THREAD_GENERATION,
      THREAD_GENERATION_PLATFORM_OPEN,
    );
    if (decision.allowed) return entitlements;
    throw generationDeniedError(decision.reason ?? FeatureDenialReason.PLAN_HIDDEN, decision.state);
  }

  /** Role and plan access are not billing state: an ended trial is the budget step's call. */
  private async load(ownerId: string): Promise<UserEntitlements> {
    try {
      return await this.entitlements.getEntitlements(ownerId, { enforceTrial: false });
    } catch {
      this.logger.warn('Thread generation access could not be checked');
      throw generationAccessUnavailableError();
    }
  }
}
