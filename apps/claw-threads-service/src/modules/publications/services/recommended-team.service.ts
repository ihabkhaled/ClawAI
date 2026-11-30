import { Injectable, Optional } from '@nestjs/common';

import { ThreadGenerationAccessService } from '../../generation-access/services/thread-generation-access.service';
import {
  RECOMMENDED_TEAM_CACHE_MAX_ENTRIES,
  RECOMMENDED_TEAM_CACHE_TTL_MS,
} from '../constants/recommended-team.constants';
import type {
  RecommendedTeamCacheEntry,
  RecommendedTeamResponse,
} from '../types/recommended-team.types';
import {
  buildRecommendedTeam,
  classifyCatalog,
  listExcludedModels,
} from '../utilities/recommended-team.utility';
import { costClassKey, needsCostClasses } from '../utilities/model-cost-class.utility';
import { ModelCatalogClient } from './model-catalog.client';
import { ModelCostClassClient } from './model-cost-class.client';
import { ModelHealthService } from './model-health.service';

/**
 * The server-owned "Recommended team" (P0-2) and the per-model availability the picker shows
 * (P0-3). Plan-aware: it uses the entitlements and the plan test the start preflight uses, over
 * the same picker catalog, so a preselected team is not refused on start. It never calls a model.
 * The answer is cached per owner for 60 s (one replica's memory; a stale answer only affects what
 * is preselected, the preflight still decides on start). Access is read on every call, before the
 * cache, and its entitlements are the ones the team is built for.
 */
@Injectable()
export class RecommendedTeamService {
  private readonly cache = new Map<string, RecommendedTeamCacheEntry>();

  constructor(
    private readonly access: ThreadGenerationAccessService,
    private readonly catalog: ModelCatalogClient,
    private readonly costClasses: ModelCostClassClient,
    @Optional() private readonly health?: ModelHealthService,
  ) {}

  async get(ownerId: string): Promise<RecommendedTeamResponse> {
    // Before the cache: a team cached a moment ago is not served once access is gone.
    const entitlements = await this.access.assertCanGenerate(ownerId);
    const now = Date.now();
    const cached = this.cache.get(ownerId);
    if (cached && cached.expiresAt > now) return cached.value;
    const [models, health] = await Promise.all([
      this.catalog.listModels(),
      this.health?.current() ?? Promise.resolve(new Map()),
    ]);
    const classes = await this.costClasses.forPlan(entitlements, models);
    const value: RecommendedTeamResponse = {
      planName: entitlements.plan?.name ?? 'current',
      team: buildRecommendedTeam(entitlements, models, health, classes),
      models: classifyCatalog(entitlements, models, health, classes),
      excluded: listExcludedModels(entitlements, models, classes),
    };
    // A price lookup that came back short (routing down) is shown but never kept for the 60 s.
    const complete =
      !needsCostClasses(entitlements) ||
      models.every(({ provider, model }) => classes.has(costClassKey(provider, model)));
    if (complete) this.remember(ownerId, value, now);
    return value;
  }

  private remember(ownerId: string, value: RecommendedTeamResponse, now: number): void {
    if (this.cache.size >= RECOMMENDED_TEAM_CACHE_MAX_ENTRIES) {
      for (const [key, entry] of this.cache) {
        if (entry.expiresAt <= now) this.cache.delete(key);
      }
      const oldest = this.cache.keys().next();
      if (this.cache.size >= RECOMMENDED_TEAM_CACHE_MAX_ENTRIES && !oldest.done) {
        this.cache.delete(oldest.value);
      }
    }
    this.cache.set(ownerId, { value, expiresAt: now + RECOMMENDED_TEAM_CACHE_TTL_MS });
  }
}
