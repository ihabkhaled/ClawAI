import { Injectable, Logger } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
} from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { ActiveHighlightPolicy } from '../../contracts/types/highlight-policy.types';
import {
  HIGHLIGHT_POLICY_CACHE_MS,
  HIGHLIGHT_POLICY_VERSION_CACHE_MAX,
} from '../constants/highlight-policy-schema.constants';
import { HighlightPolicyRepository } from '../repositories/highlight-policy.repository';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';
import type { StoredHighlightPolicyVersion } from '../types/highlight-policy.types';

/**
 * Reads the versioned policy. A missing or invalid row refuses work (fail closed). The active
 * version is cached for a few seconds per replica; a pinned version never changes.
 */
@Injectable()
export class HighlightPolicyService implements HighlightPolicyPort {
  private readonly logger = new Logger(HighlightPolicyService.name);
  private cached: { value: ActiveHighlightPolicy; expiresAt: number } | undefined;
  private readonly versions = new Map<number, ActiveHighlightPolicy>();

  constructor(private readonly repository: HighlightPolicyRepository) {}

  async active(): Promise<ActiveHighlightPolicy> {
    if (this.cached && this.cached.expiresAt > Date.now()) return this.cached.value;
    const value = this.validated(await this.repository.findActive());
    this.cached = { value, expiresAt: Date.now() + HIGHLIGHT_POLICY_CACHE_MS };
    return value;
  }

  async byVersion(version: number): Promise<ActiveHighlightPolicy> {
    const known = this.versions.get(version);
    if (known) return known;
    const value = this.validated(await this.repository.findVersion(version));
    if (this.versions.size >= HIGHLIGHT_POLICY_VERSION_CACHE_MAX) this.versions.clear();
    this.versions.set(version, value);
    return value;
  }

  planPolicy(config: HighlightPolicyConfig, planSlug: string | null): HighlightPlanPolicy {
    // A Map, so a slug such as `constructor` can never reach an object's prototype.
    const plans = new Map(Object.entries(config.plans));
    return (planSlug === null ? undefined : plans.get(planSlug)) ?? config.defaultPlan;
  }

  invalidate(): void {
    this.cached = undefined;
  }

  private validated(row: StoredHighlightPolicyVersion | null): ActiveHighlightPolicy {
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE);
    const parsed = highlightPolicySchema.safeParse(row.config);
    if (!parsed.success) {
      this.logger.error(`policy version ${String(row.version)} is invalid; work is refused`);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_INVALID);
    }
    return { version: row.version, config: parsed.data };
  }
}
