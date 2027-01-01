import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  LocalRepo,
  LocalRepoCreateInput,
  LocalRepoUpdateInput,
} from '../../../generated/prisma';
import type { PaginatedRepos } from '../types/agent.types';
import type { ListReposQueryDto } from '../dto/list-repos-query.dto';

@Injectable()
export class AgentRepoRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: LocalRepoCreateInput): Promise<LocalRepo> {
    return this.prisma.orm.public.LocalRepo.create(data);
  }

  async findById(id: string): Promise<LocalRepo | null> {
    return this.prisma.orm.public.LocalRepo.where({ id }).first();
  }

  async findAllByUser(userId: string, query: ListReposQueryDto): Promise<PaginatedRepos> {
    const skip = (query.page - 1) * query.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.LocalRepo.where({ userId }).with(
        optionalFilters({ sessionId: query.sessionId }),
      );
      const rows = await matching
        .orderBy((repo) => repo.createdAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const count = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [rows, count.total] as const;
    });
    return { data, total, page: query.page, pageSize: query.pageSize };
  }

  async update(id: string, data: LocalRepoUpdateInput): Promise<LocalRepo> {
    return this.prisma.orm.public.LocalRepo.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'LocalRepo'));
  }

  async delete(id: string): Promise<LocalRepo> {
    return this.prisma.orm.public.LocalRepo.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'LocalRepo'));
  }
}
