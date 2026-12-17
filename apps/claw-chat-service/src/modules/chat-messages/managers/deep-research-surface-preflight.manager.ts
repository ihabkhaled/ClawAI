import { HttpStatus, Injectable, Logger } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import {
  DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
  DEEP_RESEARCH_MESSAGE_KEYS,
} from '../constants/deep-research.constants';
import type {
  DeepResearchSurfaceModelCheck,
  DeepResearchSurfacePick,
  DeepResearchSurfacePickRuns,
  DeepResearchSurfacePreflight,
} from '../types/deep-research-surface.types';
import type { DeepResearchPreflight } from '../types/deep-research.types';
import { runsPerModel } from '../utilities/deep-research-surface-models.utility';
import { DeepResearchPreflightManager } from './deep-research-preflight.manager';

/**
 * The check before a surface's Deep research job starts (ADR-307). A surface runs several models (every lane of a
 * compare, every step of a chain or pipeline), so the single-model check is made for EACH of them and their estimates
 * are ADDED UP against what the user may still spend: a send whose answers cannot be written is refused before research
 * is paid for. Each weak model is named in the warnings. Nothing is spent here.
 */
@Injectable()
export class DeepResearchSurfacePreflightManager {
  private readonly logger = new Logger(DeepResearchSurfacePreflightManager.name);

  constructor(private readonly preflight: DeepResearchPreflightManager) {}

  /** The check without a refusal, for the interface to show before the user sends. */
  async check(
    userId: string,
    picks: readonly DeepResearchSurfacePick[],
  ): Promise<DeepResearchSurfacePreflight> {
    const checks: Array<{
      pick: DeepResearchSurfacePickRuns;
      found: DeepResearchPreflight;
    }> = [];
    for (const pick of runsPerModel(picks)) {
      checks.push({ pick, found: await this.preflight.check(userId, pick.provider, pick.model) });
    }
    return this.summarize(checks);
  }

  /**
   * The same check, refusing before anything is spent: a model that is not offered or not on the plan, or a sum of all
   * runs that the user's allowance cannot cover.
   */
  async assertCanRun(
    userId: string,
    picks: readonly DeepResearchSurfacePick[],
  ): Promise<DeepResearchSurfacePreflight> {
    const checks: Array<{
      pick: DeepResearchSurfacePickRuns;
      found: DeepResearchPreflight;
    }> = [];
    for (const pick of runsPerModel(picks)) {
      // Refuses by itself when the model is not usable, or when ONE report of it already exceeds the allowance.
      checks.push({
        pick,
        found: await this.preflight.assertCanWrite(userId, pick.provider, pick.model),
      });
    }
    const summary = this.summarize(checks);
    if (!summary.fits) {
      this.logger.warn(
        `assertCanRun: user=${userId} needs about ${String(summary.estimatedTokens)} tokens for ${String(summary.models.length)} models, has ${String(summary.remainingTokens)}`,
      );
      throw new BusinessException(
        'Your remaining AI allowance cannot cover the answers of every model in this run. Pick fewer or cheaper models, or wait for your limit to reset.',
        DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
        HttpStatus.TOO_MANY_REQUESTS,
        DEEP_RESEARCH_MESSAGE_KEYS.allowanceTooSmall,
        {
          estimatedTokens: summary.estimatedTokens,
          remainingTokens: summary.remainingTokens,
          models: summary.models,
        },
      );
    }
    return summary;
  }

  private summarize(
    checks: ReadonlyArray<{
      pick: DeepResearchSurfacePickRuns;
      found: DeepResearchPreflight;
    }>,
  ): DeepResearchSurfacePreflight {
    const models: DeepResearchSurfaceModelCheck[] = checks.map(({ pick, found }) => ({
      provider: pick.provider,
      model: pick.model,
      runs: pick.runs,
      warnings: found.warnings,
      estimatedTokens: found.estimatedTokens * pick.runs,
    }));
    const estimatedTokens = models.reduce((sum, model) => sum + model.estimatedTokens, 0);
    const remainingTokens = checks[0]?.found.remainingTokens ?? null;
    return {
      models,
      estimatedTokens,
      remainingTokens,
      fits: remainingTokens === null || remainingTokens >= estimatedTokens,
    };
  }
}
