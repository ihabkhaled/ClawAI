import { Inject, Injectable } from '@nestjs/common';
import type { EntitlementsAdapter } from '@claw/shared-entitlements';

import type {
  HighlightTokenQuota,
  HighlightTokenUsage,
} from '../../contracts/types/highlight-token.types';
import { HIGHLIGHT_ENTITLEMENTS_ADAPTER } from '../../models/constants/highlight-models-tokens.constants';

/**
 * The one door to auth-service's token windows (`/internal/quota/reserve|finalize|release` and the
 * entitlements read), through the same adapter chat-service uses. It counts nothing itself. A call
 * that throws is a meter that could not answer: the caller never reads that as "free".
 */
@Injectable()
export class HighlightTokenQuotaClient {
  constructor(
    @Inject(HIGHLIGHT_ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  /**
   * The user's windows as they stand now. An ended trial is not an outage (as at job start). Only calls the
   * platform pays are metered here, so bought credit never lifts a window, whatever plan the user is on now.
   */
  async windows(userId: string): Promise<HighlightTokenQuota> {
    const found = await this.entitlements.getEntitlements(userId, { enforceTrial: false });
    return { ...found.quota, boughtCreditContinues: false };
  }

  /**
   * Counts `estimatedTokens` on the day window atomically (auth's INCRBY and check). `held` is what
   * auth counted: 0 for an administrator, whose usage is recorded but never refused.
   */
  async reserve(
    userId: string,
    estimatedTokens: number,
  ): Promise<{ ok: true; held: number } | { ok: false }> {
    const answer = await this.entitlements.reserveQuota(userId, estimatedTokens);
    return answer.ok ? { ok: true, held: answer.estimate } : { ok: false };
  }

  /** Replaces the hold by what the call really used (the difference moves every window). */
  finalize(userId: string, heldTokens: number, usage: HighlightTokenUsage): Promise<void> {
    return this.entitlements.finalizeQuota({
      userId,
      planId: null,
      estimatedTokens: heldTokens,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      provider: usage.provider,
      model: usage.model,
    });
  }

  release(userId: string, heldTokens: number): Promise<void> {
    return this.entitlements.releaseQuota(userId, heldTokens);
  }
}
