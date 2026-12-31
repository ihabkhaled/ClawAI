import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  CandidateStatus,
  type ModelDiscoveryCandidate,
  type ModelDiscoveryCandidateCreateInput,
  type ModelDiscoveryCandidateUpdateInput,
} from '../../../generated/prisma';
import type { CandidateFilter, PaginatedCandidates } from '../types/discovery.types';

@Injectable()
export class DiscoveryCandidateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async bulkCreate(data: ModelDiscoveryCandidateCreateInput[]): Promise<number> {
    if (data.length === 0) return 0;
    const result = await this.prisma.orm.public.ModelDiscoveryCandidate.createAndCount(data, {
      onConflict: 'skip',
    });
    return result;
  }

  async findById(id: string): Promise<ModelDiscoveryCandidate | null> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where({ id }).first();
  }

  async findByRunId(runId: string): Promise<ModelDiscoveryCandidate[]> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where({ runId })
      .orderBy([
        (candidate) => candidate.confidence.desc(),
        (candidate) => candidate.displayName.asc(),
      ])
      .all();
  }

  async findAll(filter: CandidateFilter): Promise<PaginatedCandidates> {
    const search = filter.search?.trim() ?? '';
    const skip = (filter.page - 1) * filter.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.ModelDiscoveryCandidate.with(
        optionalFilters({
          status: filter.status,
          runId: filter.runId,
          suggestedCategory: filter.category,
          downloadStatus: filter.downloadStatus,
        }),
      ).with((query) =>
        search.length > 0
          ? query.where((candidate) =>
              or(
                candidate.name.ilike(`%${search}%`),
                candidate.displayName.ilike(`%${search}%`),
                candidate.description.ilike(`%${search}%`),
              ),
            )
          : query,
      );
      const page = await matching
        .orderBy([
          (candidate) => candidate.status.asc(),
          (candidate) => candidate.confidence.desc(),
          (candidate) => candidate.displayName.asc(),
        ])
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
    status: CandidateStatus,
    extra: Partial<ModelDiscoveryCandidateUpdateInput> = {},
  ): Promise<ModelDiscoveryCandidate> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where({ id })
      .updateFirst({ status, ...extra })
      .then((row) => requireRow(row, 'ModelDiscoveryCandidate'));
  }

  async markImported(id: string, importedEntryId: string): Promise<ModelDiscoveryCandidate> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where({ id })
      .updateFirst({ status: CandidateStatus.IMPORTED, importedEntryId })
      .then((row) => requireRow(row, 'ModelDiscoveryCandidate'));
  }

  async markRejected(id: string, reason: string): Promise<ModelDiscoveryCandidate> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where({ id })
      .updateFirst({ status: CandidateStatus.REJECTED, rejectionReason: reason })
      .then((row) => requireRow(row, 'ModelDiscoveryCandidate'));
  }

  async markDuplicate(id: string, duplicateOfId?: string): Promise<ModelDiscoveryCandidate> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where({ id })
      .updateFirst({ status: CandidateStatus.DUPLICATE, duplicateOfId: duplicateOfId ?? null })
      .then((row) => requireRow(row, 'ModelDiscoveryCandidate'));
  }

  async countByStatus(status: CandidateStatus): Promise<number> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where({ status })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async findByOllamaName(ollamaName: string): Promise<ModelDiscoveryCandidate | null> {
    return this.prisma.orm.public.ModelDiscoveryCandidate.where((candidate) =>
      candidate.ollamaName.ilike(ollamaName),
    )
      .orderBy((candidate) => candidate.createdAt.desc())
      .first();
  }

  async deleteOlderThan(cutoff: Date, keepStatus: CandidateStatus[]): Promise<number> {
    const result = await this.prisma.orm.public.ModelDiscoveryCandidate.where((candidate) =>
      and(candidate.createdAt.lt(cutoff), candidate.status.notIn(keepStatus)),
    ).deleteAndCount();
    return result;
  }
}
