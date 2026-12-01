import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  DEEP_JOB_BUNDLE_CANDIDATES,
  DEEP_JOB_MAX_SOURCES,
} from '../constants/deep-research.constants';
import type { ResearchJobSource } from '../../../generated/prisma';
import type { DeepJobSourceBrief } from '../types/deep-research.types';

/** What one job found. Reads only; writes happen inside the job's fenced checkpoint. */
@Injectable()
export class ResearchJobSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Every source of the job without its text, best first. */
  async briefs(jobId: string): Promise<DeepJobSourceBrief[]> {
    return this.prisma.researchJobSource.findMany({
      where: { jobId },
      select: {
        id: true,
        url: true,
        canonicalKey: true,
        host: true,
        title: true,
        score: true,
        fetchTried: true,
      },
      orderBy: { score: 'desc' },
      take: DEEP_JOB_MAX_SOURCES,
    });
  }

  /** The candidates of the result bundle: read pages first, then the best hits. */
  async forBundle(jobId: string): Promise<ResearchJobSource[]> {
    return this.prisma.researchJobSource.findMany({
      where: { jobId },
      orderBy: [{ fetched: 'desc' }, { score: 'desc' }],
      take: DEEP_JOB_BUNDLE_CANDIDATES,
    });
  }
}
