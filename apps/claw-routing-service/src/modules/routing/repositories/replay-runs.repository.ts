import { Injectable } from '@nestjs/common';
import { type ReplayRun } from '../../../generated/prisma';
import { toDecimal } from '../../../common/utilities/decimal.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { CreateReplayRunData } from '../types/replay-run.types';

@Injectable()
export class ReplayRunsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateReplayRunData): Promise<ReplayRun> {
    return this.prisma.orm.public.ReplayRun.create({
      name: data.name,
      filters: data.filters,
      totalReplayed: data.totalReplayed,
      changedCount: data.changedCount,
      suspiciousCount: data.suspiciousCount,
      avgConfOld: toDecimal(data.avgConfOld),
      avgConfNew: toDecimal(data.avgConfNew),
      avgImprovement: toDecimal(data.avgImprovement),
      labelBreakdown: data.labelBreakdown,
    });
  }

  async findById(id: string): Promise<ReplayRun | null> {
    return this.prisma.orm.public.ReplayRun.where({ id }).first();
  }

  async findAll(page: number, limit: number): Promise<ReplayRun[]> {
    const skip = (page - 1) * limit;
    return this.prisma.orm.public.ReplayRun.orderBy((run) => run.createdAt.desc())
      .offset(skip)
      .limit(limit)
      .all();
  }

  async countAll(): Promise<number> {
    return this.prisma.orm.public.ReplayRun.aggregate((agg) => ({ total: agg.count() })).then(
      ({ total }) => total,
    );
  }
}
