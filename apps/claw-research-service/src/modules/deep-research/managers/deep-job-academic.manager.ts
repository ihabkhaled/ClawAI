import { Injectable } from '@nestjs/common';

import { PlatformSearchService } from '../../platforms/services/platform-search.service';
import { DEEP_JOB_ACADEMIC_WEIGHT } from '../constants/deep-research.constants';
import { headOf } from '../utilities/deep-job-query-planner.utility';
import { hitsOfQuery } from '../utilities/deep-job-sources.utility';
import type { ResearchJob, ResearchPlatform } from '../../../generated/prisma';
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
    const outcomes = await this.platforms.runApiPlatforms(job.userId, platforms, query, []);
    const answered = outcomes.filter((outcome) => outcome.results.length > 0);
    return {
      hits: answered.flatMap((outcome) =>
        hitsOfQuery(query, outcome.results, DEEP_JOB_ACADEMIC_WEIGHT),
      ),
      providersUsed: answered.map((outcome) => outcome.name),
    };
  }
}
