import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEEP_JOB_MAX_SOURCES } from '../constants/deep-research.constants';
import type { ResearchJobSource } from '../../../generated/prisma';

/** The sources of one job for its detail page. Reads only. */
@Injectable()
export class ResearchJobSourceViewRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Cited sources first (by citation number), then the pages that were read, then the rest. */
  async forDetail(jobId: string): Promise<ResearchJobSource[]> {
    return this.prisma.researchJobSource.findMany({
      where: { jobId },
      orderBy: [
        { citationIndex: { sort: 'asc', nulls: 'last' } },
        { fetched: 'desc' },
        { score: 'desc' },
      ],
      take: DEEP_JOB_MAX_SOURCES,
    });
  }
}
