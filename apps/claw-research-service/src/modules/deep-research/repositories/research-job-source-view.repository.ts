import { Injectable } from '@nestjs/common';

import { byFetched } from '../utilities/deep-job-source-order.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEFAULT_DEEP_JOB_RUN_LIMITS } from '../utilities/deep-job-run-limits.utility';
import type { ResearchJobSource } from '../../../generated/prisma';

/** The sources of one job for its detail page (at most `limit`, registry key `research.deepJob.sourcesShownLimit`). Reads only. */
@Injectable()
export class ResearchJobSourceViewRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Cited sources first (by citation number), then the pages that were read, then the rest. */
  async forDetail(
    jobId: string,
    limit: number = DEFAULT_DEEP_JOB_RUN_LIMITS.sourcesShownLimit,
  ): Promise<ResearchJobSource[]> {
    return this.prisma.orm.public.ResearchJobSource.where({ jobId })
      .orderBy([
        (source) => source.citationIndex.asc({ nulls: 'last' }),
        byFetched,
        (source) => source.score.desc(),
      ])
      .limit(limit)
      .all();
  }
}
