import { requireRow } from '@claw/shared-utilities';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  DiscoveryRunStatus,
  type ModelDiscoveryRun,
  type ModelDiscoveryRunCreateInput,
  type ModelDiscoveryRunUpdateInput,
} from '../../../generated/prisma';
import type { DiscoveryRunWithCounts, PaginatedRuns, RunFilter } from '../types/discovery.types';

@Injectable()
export class DiscoveryRunRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: ModelDiscoveryRunCreateInput): Promise<ModelDiscoveryRun> {
    return this.prisma.orm.public.ModelDiscoveryRun.create(data);
  }

  async findById(id: string): Promise<DiscoveryRunWithCounts | null> {
    return this.prisma.orm.public.ModelDiscoveryRun.where({ id }).include('source').first();
  }

  async findAll(filter: RunFilter): Promise<PaginatedRuns> {
    const skip = (filter.page - 1) * filter.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.ModelDiscoveryRun.with(
        optionalFilters({ sourceId: filter.sourceId, status: filter.status }),
      );
      const page = await matching
        .include('source')
        .orderBy((run) => run.startedAt.desc())
        .offset(skip)
        .limit(filter.pageSize)
        .all();
      const counted = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [page, counted.total] as const;
    });

    return { data, total, page: filter.page, pageSize: filter.pageSize };
  }

  async updateStatus(
    id: string,
    status: DiscoveryRunStatus,
    extra: Partial<ModelDiscoveryRunUpdateInput> = {},
  ): Promise<ModelDiscoveryRun> {
    return this.prisma.orm.public.ModelDiscoveryRun.where({ id })
      .updateFirst({ status, ...extra })
      .then((row) => requireRow(row, 'ModelDiscoveryRun'));
  }

  async markCompleted(
    id: string,
    counts: { discovered: number; imported: number; skipped: number; failed: number },
  ): Promise<ModelDiscoveryRun> {
    return this.prisma.orm.public.ModelDiscoveryRun.where({ id })
      .updateFirst({
        status: DiscoveryRunStatus.COMPLETED,
        discoveredCount: counts.discovered,
        importedCount: counts.imported,
        skippedCount: counts.skipped,
        failedCount: counts.failed,
        completedAt: new Date(),
      })
      .then((row) => requireRow(row, 'ModelDiscoveryRun'));
  }

  async markFailed(id: string, errorMessage: string): Promise<ModelDiscoveryRun> {
    return this.prisma.orm.public.ModelDiscoveryRun.where({ id })
      .updateFirst({
        status: DiscoveryRunStatus.FAILED,
        errorMessage,
        completedAt: new Date(),
      })
      .then((row) => requireRow(row, 'ModelDiscoveryRun'));
  }

  async findLatestCompleted(sourceId: string): Promise<ModelDiscoveryRun | null> {
    return this.prisma.orm.public.ModelDiscoveryRun.where({
      sourceId,
      status: DiscoveryRunStatus.COMPLETED,
    })
      .orderBy((run) => run.completedAt.desc())
      .first();
  }
}
