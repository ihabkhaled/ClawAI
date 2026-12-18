import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  Prisma,
  ResearchCatalogSource,
  ResearchProbeVerdict,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../generated/prisma';
import type { CatalogSourceFilter } from '../types/catalog.types';

@Injectable()
export class CatalogSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  private where(filter: CatalogSourceFilter): Prisma.ResearchCatalogSourceWhereInput {
    const text = filter.search?.trim();
    return {
      ...(filter.countries === undefined || filter.countries.length === 0
        ? {}
        : { countries: { hasSome: filter.countries } }),
      ...(filter.languages === undefined || filter.languages.length === 0
        ? {}
        : { languages: { hasSome: filter.languages } }),
      ...(filter.types === undefined || filter.types.length === 0
        ? {}
        : { sourceType: { in: filter.types } }),
      ...(filter.verdicts === undefined || filter.verdicts.length === 0
        ? {}
        : { lastVerdict: { in: filter.verdicts } }),
      ...(filter.unprobed === true ? { lastVerdict: null } : {}),
      ...(filter.enabled === undefined ? {} : { enabled: filter.enabled }),
      ...(filter.withFeedOnly === true ? { feedUrl: { not: null } } : {}),
      ...(text === undefined || text.length === 0
        ? {}
        : {
            OR: [
              { domain: { contains: text, mode: 'insensitive' } },
              { name: { contains: text, mode: 'insensitive' } },
            ],
          }),
    };
  }

  async page(
    filter: CatalogSourceFilter,
    skip: number,
    take: number,
  ): Promise<{ rows: ResearchCatalogSource[]; total: number }> {
    const where = this.where(filter);
    const [rows, total] = await Promise.all([
      this.prisma.researchCatalogSource.findMany({
        where,
        orderBy: [{ domain: 'asc' }],
        skip,
        take,
      }),
      this.prisma.researchCatalogSource.count({ where }),
    ]);
    return { rows, total };
  }

  /** At most `take` enabled sources matching the filter, best-proven first (a feed, then a good verdict). */
  async pick(filter: CatalogSourceFilter, take: number): Promise<ResearchCatalogSource[]> {
    return this.prisma.researchCatalogSource.findMany({
      where: this.where({ ...filter, enabled: true }),
      orderBy: [{ successCount: 'desc' }, { domain: 'asc' }],
      take,
    });
  }

  findById(id: string): Promise<ResearchCatalogSource | null> {
    return this.prisma.researchCatalogSource.findUnique({ where: { id } });
  }

  findByDomain(domain: string): Promise<ResearchCatalogSource | null> {
    return this.prisma.researchCatalogSource.findUnique({ where: { domain } });
  }

  async findManyByDomains(domains: string[]): Promise<ResearchCatalogSource[]> {
    return this.prisma.researchCatalogSource.findMany({ where: { domain: { in: domains } } });
  }

  async listDomains(): Promise<string[]> {
    const rows = await this.prisma.researchCatalogSource.findMany({ select: { domain: true } });
    return rows.map((row) => row.domain);
  }

  create(data: Prisma.ResearchCatalogSourceCreateInput): Promise<ResearchCatalogSource> {
    return this.prisma.researchCatalogSource.create({ data });
  }

  /** Inserts the rows whose domain is new; an existing domain is skipped, never updated. */
  async createMissing(rows: Prisma.ResearchCatalogSourceCreateManyInput[]): Promise<number> {
    const result = await this.prisma.researchCatalogSource.createMany({
      data: rows,
      skipDuplicates: true,
    });
    return result.count;
  }

  /**
   * Switches off seeded rows nobody has touched: still `isSystem`, still enabled and `updatedBy` empty. Any admin edit,
   * enable or disable sets `updatedBy`, so an edited row never matches and is never rewritten; a row that is already
   * off, or that an administrator switched back on, does not match either. Never deletes. Returns the rows switched off.
   */
  async switchOffUntouchedSeeded(domains: string[]): Promise<number> {
    const result = await this.prisma.researchCatalogSource.updateMany({
      where: { domain: { in: domains }, isSystem: true, enabled: true, updatedBy: null },
      data: { enabled: false },
    });
    return result.count;
  }

  update(
    id: string,
    data: Prisma.ResearchCatalogSourceUpdateInput,
  ): Promise<ResearchCatalogSource> {
    return this.prisma.researchCatalogSource.update({ where: { id }, data });
  }

  delete(id: string): Promise<ResearchCatalogSource> {
    return this.prisma.researchCatalogSource.delete({ where: { id } });
  }

  /** One probe result: verdict and route replace the last ones, the counters move by one. */
  recordProbe(
    id: string,
    result: {
      verdict: ResearchProbeVerdict;
      route: ResearchReadRoute | null;
      feedUrl: string | null;
      success: boolean;
      at: Date;
    },
  ): Promise<ResearchCatalogSource> {
    return this.prisma.researchCatalogSource.update({
      where: { id },
      data: {
        lastVerdict: result.verdict,
        readRoute: result.route,
        lastProbedAt: result.at,
        ...(result.feedUrl === null ? {} : { feedUrl: result.feedUrl }),
        ...(result.success
          ? { successCount: { increment: 1 } }
          : { failureCount: { increment: 1 } }),
      },
    });
  }

  /**
   * The next sources a catalogue-wide probe visits: enabled, matching the run's scope, not probed since `before`
   * (so a source the run just probed drops out), never one in `skip` (a source that failed outright this run),
   * oldest-probed first and never-probed first of all.
   */
  nextForProbe(
    scope: { country: string | null; type: ResearchSourceType | null },
    before: Date,
    skip: readonly string[],
    take: number,
  ): Promise<ResearchCatalogSource[]> {
    return this.prisma.researchCatalogSource.findMany({
      where: {
        enabled: true,
        ...(scope.country === null ? {} : { countries: { has: scope.country } }),
        ...(scope.type === null ? {} : { sourceType: scope.type }),
        id: { notIn: [...skip] },
        OR: [{ lastProbedAt: null }, { lastProbedAt: { lt: before } }],
      },
      orderBy: [{ lastProbedAt: { sort: 'asc', nulls: 'first' } }, { domain: 'asc' }],
      take,
    });
  }

  /** How many enabled sources a run with this scope could visit. */
  countProbeable(scope: {
    country: string | null;
    type: ResearchSourceType | null;
  }): Promise<number> {
    return this.prisma.researchCatalogSource.count({
      where: {
        enabled: true,
        ...(scope.country === null ? {} : { countries: { has: scope.country } }),
        ...(scope.type === null ? {} : { sourceType: scope.type }),
      },
    });
  }

  countAll(): Promise<number> {
    return this.prisma.researchCatalogSource.count();
  }
}
