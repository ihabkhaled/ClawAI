import { or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ResearchCatalogSource,
  ResearchCatalogSourceCreateInput,
  ResearchCatalogSourceUpdateInput,
  ResearchProbeVerdict,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../generated/prisma';
import { escapeLike } from '../../../common/utilities/sql-like.utility';
import type { PrismaModels } from '../../../generated/prisma/client';
import type { CatalogSourceFilter } from '../types/catalog.types';

@Injectable()
export class CatalogSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The catalogue rows the filter names; a part left empty filters nothing. */
  private matching(filter: CatalogSourceFilter): PrismaModels['ResearchCatalogSource'] {
    const { countries = [], languages = [], types = [], verdicts = [], enabled } = filter;
    const text = filter.search?.trim() ?? '';
    const pattern = `%${escapeLike(text)}%`;
    return this.prisma.orm.public.ResearchCatalogSource.with(
      (query) =>
        countries.length > 0 &&
        query.where((source, { fns }) =>
          or(
            ...countries.map((country) =>
              fns.raw`${country} = ANY(${source.countries})`.returns('pg/bool@1'),
            ),
          ),
        ),
    )
      .with(
        (query) =>
          languages.length > 0 &&
          query.where((source, { fns }) =>
            or(
              ...languages.map((language) =>
                fns.raw`${language} = ANY(${source.languages})`.returns('pg/bool@1'),
              ),
            ),
          ),
      )
      .with((query) => types.length > 0 && query.where((source) => source.sourceType.in(types)))
      .with(
        (query) => verdicts.length > 0 && query.where((source) => source.lastVerdict.in(verdicts)),
      )
      .with(
        (query) => filter.unprobed === true && query.where((source) => source.lastVerdict.isNull()),
      )
      .with((query) => enabled !== undefined && query.where({ enabled }))
      .with(
        (query) =>
          filter.withFeedOnly === true && query.where((source) => source.feedUrl.isNotNull()),
      )
      .with(
        (query) =>
          text.length > 0 &&
          query.where((source) => or(source.domain.ilike(pattern), source.name.ilike(pattern))),
      );
  }

  async page(
    filter: CatalogSourceFilter,
    skip: number,
    take: number,
  ): Promise<{ rows: ResearchCatalogSource[]; total: number }> {
    const matching = this.matching(filter);
    const [rows, { total }] = await Promise.all([
      matching
        .orderBy((source) => source.domain.asc())
        .offset(skip)
        .limit(take)
        .all(),
      matching.aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { rows, total };
  }

  /** At most `take` enabled sources matching the filter, best-proven first (a feed, then a good verdict). */
  async pick(filter: CatalogSourceFilter, take: number): Promise<ResearchCatalogSource[]> {
    return this.matching({ ...filter, enabled: true })
      .orderBy([(source) => source.successCount.desc(), (source) => source.domain.asc()])
      .limit(take)
      .all();
  }

  findById(id: string): Promise<ResearchCatalogSource | null> {
    return this.prisma.orm.public.ResearchCatalogSource.where({ id }).first();
  }

  findByDomain(domain: string): Promise<ResearchCatalogSource | null> {
    return this.prisma.orm.public.ResearchCatalogSource.where({ domain }).first();
  }

  async findManyByDomains(domains: string[]): Promise<ResearchCatalogSource[]> {
    return this.prisma.orm.public.ResearchCatalogSource.where((source) =>
      source.domain.in(domains),
    ).all();
  }

  async listDomains(): Promise<string[]> {
    const rows = await this.prisma.orm.public.ResearchCatalogSource.select('domain').all();
    return rows.map((row) => row.domain);
  }

  create(data: ResearchCatalogSourceCreateInput): Promise<ResearchCatalogSource> {
    return this.prisma.orm.public.ResearchCatalogSource.create(data);
  }

  /** Inserts the rows whose domain is new; an existing domain is skipped, never updated. */
  async createMissing(rows: ResearchCatalogSourceCreateInput[]): Promise<number> {
    const result = await this.prisma.orm.public.ResearchCatalogSource.createAndCount(rows, {
      onConflict: 'skip',
    });
    return result;
  }

  /**
   * Switches off seeded rows nobody has touched: still `isSystem`, still enabled and `updatedBy` empty. Any admin edit,
   * enable or disable sets `updatedBy`, so an edited row never matches and is never rewritten; a row that is already
   * off, or that an administrator switched back on, does not match either. Never deletes. Returns the rows switched off.
   */
  async switchOffUntouchedSeeded(domains: string[]): Promise<number> {
    const result = await this.prisma.orm.public.ResearchCatalogSource.where({
      isSystem: true,
      enabled: true,
      updatedBy: null,
    })
      .where((source) => source.domain.in(domains))
      .updateAndCount({ enabled: false });
    return result;
  }

  update(id: string, data: ResearchCatalogSourceUpdateInput): Promise<ResearchCatalogSource> {
    return this.prisma.orm.public.ResearchCatalogSource.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'ResearchCatalogSource'));
  }

  delete(id: string): Promise<ResearchCatalogSource> {
    return this.prisma.orm.public.ResearchCatalogSource.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'ResearchCatalogSource'));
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
    return this.prisma.orm.public.ResearchCatalogSource.where({ id })
      .updateFirst((source, { fns }) => ({
        lastVerdict: result.verdict,
        readRoute: result.route,
        lastProbedAt: result.at,
        ...(result.feedUrl === null ? {} : { feedUrl: result.feedUrl }),
        ...(result.success
          ? { successCount: fns.raw`${source.successCount} + ${1}`.returns('pg/int4@1') }
          : { failureCount: fns.raw`${source.failureCount} + ${1}`.returns('pg/int4@1') }),
      }))
      .then((row) => requireRow(row, 'ResearchCatalogSource'));
  }

  /**
   * The next sources a catalogue-wide probe visits: enabled, matching the run's scope, not probed since `before`
   * (so a source the run just probed drops out), never one in `skip` (a source that failed outright this run),
   * oldest-probed first and never-probed first of all.
   */
  async nextForProbe(
    scope: { country: string | null; type: ResearchSourceType | null },
    before: Date,
    skip: readonly string[],
    take: number,
  ): Promise<ResearchCatalogSource[]> {
    return this.probeable(scope)
      .where((source) => source.id.notIn([...skip]))
      .where((source) => or(source.lastProbedAt.isNull(), source.lastProbedAt.lt(before)))
      .orderBy([
        (source) => source.lastProbedAt.asc({ nulls: 'first' }),
        (source) => source.domain.asc(),
      ])
      .limit(take)
      .all();
  }

  /** How many enabled sources a run with this scope could visit. */
  countProbeable(scope: {
    country: string | null;
    type: ResearchSourceType | null;
  }): Promise<number> {
    return this.probeable(scope)
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  private probeable({
    country,
    type,
  }: {
    country: string | null;
    type: ResearchSourceType | null;
  }): PrismaModels['ResearchCatalogSource'] {
    return this.matching({ enabled: true, ...(type === null ? {} : { types: [type] }) }).with(
      (query) =>
        country !== null &&
        query.where((source, { fns }) =>
          fns.raw`${country} = ANY(${source.countries})`.returns('pg/bool@1'),
        ),
    );
  }

  countAll(): Promise<number> {
    return this.prisma.orm.public.ResearchCatalogSource.aggregate((agg) => ({
      total: agg.count(),
    })).then(({ total }) => total);
  }
}
