import { Inject, Injectable } from '@nestjs/common';
import { HighlightErrorCode, type HighlightPlanLimitsResponse } from '@claw/shared-types';

import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_PLAN_LIMITS_CACHE_MS } from '../constants/highlight-plan-limits.constants';
import { toHighlightPlanLimits } from '../utilities/highlight-plan-limits.utility';

/**
 * `GET /highlights/plans`: the plan limits of the ACTIVE policy, for visitors (ADR-256). It is not
 * behind the feature switch (a visitor may read the limits while creating is off) but it never
 * guesses: when the policy cannot be read it throws `HIGHLIGHT_POLICY_UNAVAILABLE` (503, no
 * numbers), and a failure is not cached and no old answer is served in its place.
 */
@Injectable()
export class HighlightPlanLimitsService {
  private cached: { value: HighlightPlanLimitsResponse; expiresAt: number } | undefined;
  private pending: Promise<HighlightPlanLimitsResponse> | undefined;

  constructor(@Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort) {}

  limits(): Promise<HighlightPlanLimitsResponse> {
    if (this.cached && this.cached.expiresAt > Date.now())
      return Promise.resolve(this.cached.value);
    // One read for every request that arrives while it runs.
    this.pending ??= this.read().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async read(): Promise<HighlightPlanLimitsResponse> {
    try {
      const active = await this.policy.active();
      const value = toHighlightPlanLimits(active.version, active.config);
      this.cached = { value, expiresAt: Date.now() + HIGHLIGHT_PLAN_LIMITS_CACHE_MS };
      return value;
    } catch {
      // Missing row, invalid version or a database error: all the same to a visitor.
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE);
    }
  }
}
