import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DEEP_JOB_BUNDLE_CANDIDATES } from '../constants/deep-research.constants';
import type { ResearchJobSource } from '../../../generated/prisma';
import type { DeepJobSourceBrief } from '../types/deep-research.types';
import type { DeepJobReadTotals } from '../types/deep-discovery.types';

/** What one job found. Reads only; writes happen inside the job's fenced checkpoint. */
@Injectable()
export class ResearchJobSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Every source of the job without its text, best first. */
  async briefs(jobId: string, limit: number): Promise<DeepJobSourceBrief[]> {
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
        rankPage: true,
        rankPosition: true,
        language: true,
        sourceType: true,
      },
      orderBy: [{ score: 'desc' }, { canonicalKey: 'asc' }],
      take: limit,
    });
  }

  /**
   * What the job has already read, per site, source type and language, for the fair selector's quotas. Counts only:
   * no page text is loaded.
   */
  async readTotals(jobId: string): Promise<DeepJobReadTotals> {
    const [hosts, types, languages] = await Promise.all([
      this.prisma.researchJobSource.groupBy({
        by: ['host'],
        where: { jobId, fetchTried: true },
        _count: { _all: true },
      }),
      this.prisma.researchJobSource.groupBy({
        by: ['sourceType'],
        where: { jobId, fetchTried: true },
        _count: { _all: true },
      }),
      this.prisma.researchJobSource.groupBy({
        by: ['language'],
        where: { jobId, fetchTried: true },
        _count: { _all: true },
      }),
    ]);
    return {
      hosts: new Map(hosts.map((row) => [row.host, row._count._all])),
      types: new Map(types.map((row) => [row.sourceType, row._count._all])),
      languages: new Map(languages.map((row) => [row.language ?? 'und', row._count._all])),
    };
  }

  /** Video links the job found and could not read as a page, best first. */
  async unreadVideos(jobId: string, hosts: readonly string[], limit: number): Promise<string[]> {
    const rows = await this.prisma.researchJobSource.findMany({
      where: { jobId, fetched: false, host: { in: [...hosts] } },
      select: { url: true },
      orderBy: [{ score: 'desc' }, { canonicalKey: 'asc' }],
      take: limit,
    });
    return rows.map((row) => row.url);
  }

  async idOfUrl(jobId: string, url: string): Promise<string | null> {
    const row = await this.prisma.researchJobSource.findFirst({
      where: { jobId, url },
      select: { id: true },
    });
    return row?.id ?? null;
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
