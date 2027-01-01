import { Injectable } from '@nestjs/common';

import { byFetched } from '../utilities/deep-job-source-order.utility';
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
    return this.prisma.orm.public.ResearchJobSource.where({ jobId })
      .select(
        'id',
        'url',
        'canonicalKey',
        'host',
        'title',
        'score',
        'fetchTried',
        'rankPage',
        'rankPosition',
        'language',
        'sourceType',
      )
      .orderBy([(source) => source.score.desc(), (source) => source.canonicalKey.asc()])
      .limit(limit)
      .all();
  }

  /**
   * What the job has already read, per site, source type and language, for the fair selector's quotas. Counts only:
   * no page text is loaded.
   */
  async readTotals(jobId: string): Promise<DeepJobReadTotals> {
    const [hosts, types, languages] = await Promise.all([
      this.prisma.orm.public.ResearchJobSource.where({ jobId, fetchTried: true })
        .groupBy('host')
        .aggregate((agg) => ({ count: agg.count() })),
      this.prisma.orm.public.ResearchJobSource.where({ jobId, fetchTried: true })
        .groupBy('sourceType')
        .aggregate((agg) => ({ count: agg.count() })),
      this.prisma.orm.public.ResearchJobSource.where({ jobId, fetchTried: true })
        .groupBy('language')
        .aggregate((agg) => ({ count: agg.count() })),
    ]);
    return {
      hosts: new Map(hosts.map((row) => [row.host, row.count])),
      types: new Map(types.map((row) => [row.sourceType, row.count])),
      languages: new Map(languages.map((row) => [row.language ?? 'und', row.count])),
    };
  }

  /** Video links the job found and could not read as a page, best first. */
  async unreadVideos(jobId: string, hosts: readonly string[], limit: number): Promise<string[]> {
    const rows = await this.prisma.orm.public.ResearchJobSource.where({ jobId, fetched: false })
      .where((source) => source.host.in([...hosts]))
      .select('url')
      .orderBy([(source) => source.score.desc(), (source) => source.canonicalKey.asc()])
      .limit(limit)
      .all();
    return rows.map((row) => row.url);
  }

  async idOfUrl(jobId: string, url: string): Promise<string | null> {
    const row = await this.prisma.orm.public.ResearchJobSource.where({ jobId, url })
      .select('id')
      .first();
    return row?.id ?? null;
  }

  /** The candidates of the result bundle: read pages first, then the best hits. */
  async forBundle(jobId: string): Promise<ResearchJobSource[]> {
    return this.prisma.orm.public.ResearchJobSource.where({ jobId })
      .orderBy([byFetched, (source) => source.score.desc()])
      .limit(DEEP_JOB_BUNDLE_CANDIDATES)
      .all();
  }
}
