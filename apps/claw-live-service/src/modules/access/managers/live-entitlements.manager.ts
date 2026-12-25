import { Inject, Injectable, Logger } from '@nestjs/common';
import type { EntitlementsAdapter } from '@claw/shared-entitlements';

import { assertTrialLive } from '../../../common/utilities/assert-trial-live.utility';
import { FeatureAccessUnavailableException } from '../../../common/errors/feature-access.exceptions';
import {
  LIVE_ACCESS_CACHE_MAX_ENTRIES,
  LIVE_ACCESS_GRACE_MS,
  LIVE_ENTITLEMENTS_ADAPTER,
} from '../constants/live-access.constants';
import type { LiveEntitlementsSnapshot } from '../types/live-access.types';

/**
 * The one place Live asks auth-service about a user, with the last good answer kept per replica.
 * A failed question never becomes an empty or default answer: it is a recent good one (only for a
 * running session or a settlement, at most LIVE_ACCESS_GRACE_MS old) or a 503.
 */
@Injectable()
export class LiveEntitlementsManager {
  private readonly logger = new Logger(LiveEntitlementsManager.name);
  private readonly answers = new Map<string, LiveEntitlementsSnapshot>();

  constructor(
    @Inject(LIVE_ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  /** Asks now, for new work. Throws FeatureAccessUnavailableException when there is no answer. */
  async fresh(userId: string): Promise<LiveEntitlementsSnapshot> {
    const snapshot = await this.ask(userId);
    if (this.answers.size >= LIVE_ACCESS_CACHE_MAX_ENTRIES) this.answers.clear();
    this.answers.set(userId, snapshot);
    return snapshot;
  }

  assertTrialLive(userId: string): Promise<void> {
    return assertTrialLive(this.entitlements, userId);
  }

  /**
   * An answer at most `maxAgeMs` old. When asking again fails, the last good one still counts while
   * it is within the grace window.
   */
  async recent(userId: string, maxAgeMs: number): Promise<LiveEntitlementsSnapshot> {
    const known = this.answers.get(userId);
    if (known && Date.now() - known.checkedAt <= maxAgeMs) return known;
    try {
      return await this.fresh(userId);
    } catch (error: unknown) {
      const kept = this.answers.get(userId);
      if (kept && Date.now() - kept.checkedAt <= LIVE_ACCESS_GRACE_MS) return kept;
      throw error;
    }
  }

  private async ask(userId: string): Promise<LiveEntitlementsSnapshot> {
    try {
      // Role and plan state are not billing state: an ended trial must not read as an outage.
      const found = await this.entitlements.getEntitlements(userId, { enforceTrial: false });
      if (!Array.isArray(found.permissions)) throw new Error('unreadable entitlements answer');
      return {
        isAdmin: found.isAdmin === true,
        permissions: found.permissions,
        featureAccess: found.featureAccess,
        planSlug: found.plan?.slug ?? null,
        checkedAt: Date.now(),
      };
    } catch (error: unknown) {
      this.logger.warn(
        `entitlements lookup failed userId=${userId} error=${error instanceof Error ? error.message : String(error)}`,
      );
      throw new FeatureAccessUnavailableException();
    }
  }
}
