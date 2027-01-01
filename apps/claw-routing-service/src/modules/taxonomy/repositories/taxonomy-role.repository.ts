import { Injectable, Logger } from '@nestjs/common';
import { optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { type DomainTag, type TaxonomyRoleCreateInput } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type TaxonomyRoleRecord } from '../types/taxonomy.types';

@Injectable()
export class TaxonomyRoleRepository {
  private readonly logger = new Logger(TaxonomyRoleRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<TaxonomyRoleRecord | null> {
    const row = await this.prisma.orm.public.TaxonomyRole.where({ id }).first();
    return row;
  }

  async findByKey(roleKey: string): Promise<TaxonomyRoleRecord | null> {
    const row = await this.prisma.orm.public.TaxonomyRole.where({ roleKey }).first();
    return row;
  }

  async list(filters: {
    industry?: string;
    domain?: DomainTag;
    search?: string;
    skip: number;
    take: number;
  }): Promise<{ items: TaxonomyRoleRecord[]; total: number }> {
    const [rows, total] = await this.prisma.transaction(async (tx) => {
      const { search } = filters;
      const matching = tx.orm.public.TaxonomyRole.with(
        optionalFilters({ industryKey: filters.industry, domainKey: filters.domain }),
      ).with((query) =>
        search
          ? query.where((role) =>
              or(role.displayName.ilike(`%${search}%`), role.roleKey.ilike(`%${search}%`)),
            )
          : query,
      );
      const page = await matching
        .orderBy((role) => role.roleKey.asc())
        .offset(filters.skip)
        .limit(filters.take)
        .all();
      const counted = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [page, counted.total] as const;
    });
    this.logger.debug(`list total=${total} returned=${rows.length}`);
    return { items: rows, total };
  }

  async create(data: TaxonomyRoleCreateInput): Promise<TaxonomyRoleRecord> {
    this.logger.log(`create roleKey=${data.roleKey}`);
    return this.prisma.orm.public.TaxonomyRole.create(data);
  }

  async upsertByKey(
    roleKey: string,
    create: TaxonomyRoleCreateInput,
    update: Partial<TaxonomyRoleCreateInput>,
  ): Promise<TaxonomyRoleRecord> {
    return this.prisma.orm.public.TaxonomyRole.upsert({
      create: { ...create, roleKey },
      update: update,
      conflictOn: ['roleKey'],
    });
  }
}
