import { Injectable } from '@nestjs/common';

import { type ResearchJob, type ResearchPlatform } from '../../../generated/prisma';
import { PlatformSearchService } from '../../platforms/services/platform-search.service';
import { DEEP_JOB_ACADEMIC_WEIGHT } from '../constants/deep-research.constants';
import { headOf } from '../utilities/deep-job-query-planner.utility';
import { sourceTypeOfPlatform } from '../utilities/deep-job-academic.utility';
import { hitsOfQuery } from '../utilities/deep-job-sources.utility';
import type { DeepJobAcademicFound } from '../types/deep-research.types';

/**
 * A job's one academic round: the head of the owner's topic (never page or model
 * text) to the academic platform APIs. Each request is metered like any platform
 * call; a platform that fails is simply left out.
 */
@Injectable()
export class DeepJobAcademicManager {
  constructor(private readonly platforms: PlatformSearchService) {}

  async run(
    job: ResearchJob,
    platforms: readonly ResearchPlatform[],
  ): Promise<DeepJobAcademicFound> {
    if (platforms.length === 0) {
      return { hits: [], providersUsed: [] };
    }
    const query = headOf(job.topic);
    // A failed platform call is an outcome without results; a failure of the whole round must not stop the job either.
    const outcomes = await this.platforms
      .runApiPlatforms(job.userId, platforms, query, [])
      .catch(() => []);
    const answered = outcomes.filter((outcome) => outcome.results.length > 0);
    const rowOf = new Map(platforms.map((platform) => [platform.slug, platform]));
    return {
      hits: answered.flatMap((outcome) =>
        hitsOfQuery(query, outcome.results, DEEP_JOB_ACADEMIC_WEIGHT).map((hit, position) => ({
          ...hit,
          rankPage: 1,
          rankPosition: position + 1,
          sourceType: sourceTypeOfPlatform(rowOf.get(outcome.slug)),
        })),
      ),
      providersUsed: answered.map((outcome) => outcome.name),
    };
  }
}
