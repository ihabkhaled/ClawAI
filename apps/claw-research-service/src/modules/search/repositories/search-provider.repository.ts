import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { CHAT_REACHABLE } from '../constants/chat-reachable.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { isAskableProvider } from '../utilities/provider-askable.utility';
import type {
  SearchProvider,
  SearchProviderCreateInput,
  SearchProviderUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class SearchProviderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: SearchProviderCreateInput): Promise<SearchProvider> {
    return this.prisma.orm.public.SearchProvider.create(data);
  }

  async findById(id: string): Promise<SearchProvider | null> {
    return this.prisma.orm.public.SearchProvider.where({ id }).first();
  }

  async findByName(name: string): Promise<SearchProvider | null> {
    return this.prisma.orm.public.SearchProvider.where({ name }).first();
  }

  /** The rows chat research may use: never a job-only row (ADR-309), whatever its other flags say. */
  async findFirstEnabled(): Promise<SearchProvider | null> {
    return (await this.findEnabled())[0] ?? null;
  }

  /**
   * The rows a chat research search may ask. A row marked `deepResearchOnly` (too slow or too dear for a chat turn)
   * is never one of them; an archived row, a row out of credit and a keyless template row are never asked by anyone.
   */
  async findEnabled(): Promise<SearchProvider[]> {
    const rows = await this.prisma.orm.public.SearchProvider.where({
      deepResearchOnly: CHAT_REACHABLE.deepResearchOnly,
      purpose: CHAT_REACHABLE.purpose,
      enabled: true,
      status: 'ACTIVE',
      archivedAt: null,
    })
      .where((provider) => provider.kind.neq(CHAT_REACHABLE.kind.not))
      .orderBy([(provider) => provider.priority.asc(), (provider) => provider.createdAt.asc()])
      .all();
    return rows.filter((row) => isAskableProvider(row));
  }

  /**
   * The search rows a Deep research job may ask: every enabled, ACTIVE, not archived row that answers web searches
   * (`deepResearchOnly` rows included, an actor row never), except one the vendor said is out of credit. Rank order.
   */
  async findForDeepResearch(): Promise<SearchProvider[]> {
    const rows = await this.prisma.orm.public.SearchProvider.where({
      enabled: true,
      status: 'ACTIVE',
      purpose: 'SEARCH',
      archivedAt: null,
      creditExhaustedAt: null,
    })
      .where((provider) => provider.kind.neq('ACTOR_RUN'))
      .orderBy([(provider) => provider.priority.asc(), (provider) => provider.createdAt.asc()])
      .all();
    return rows.filter((row) => isAskableProvider(row));
  }

  /** The enabled vendor rows (paid reads of public content): job-only rows, for Deep research jobs only. */
  async findEnabledVendorRows(): Promise<SearchProvider[]> {
    const rows = await this.prisma.orm.public.SearchProvider.where({
      enabled: true,
      status: 'ACTIVE',
      archivedAt: null,
    })
      .where((provider) =>
        or(
          provider.purpose.eq('PLATFORM_READ'),
          provider.deepResearchOnly.eq(true),
          provider.kind.eq('ACTOR_RUN'),
        ),
      )
      .orderBy([(provider) => provider.priority.asc(), (provider) => provider.createdAt.asc()])
      .all();
    return rows.filter((row) => isAskableProvider(row));
  }

  /** Every row an admin works with: archived rows are never listed. */
  async list(): Promise<SearchProvider[]> {
    return this.prisma.orm.public.SearchProvider.where({ archivedAt: null })
      .orderBy([(provider) => provider.priority.asc(), (provider) => provider.name.asc()])
      .all();
  }

  async findManyByNames(names: string[]): Promise<SearchProvider[]> {
    return this.prisma.orm.public.SearchProvider.where((provider) => provider.name.in(names)).all();
  }

  /** Rows made from one of the given templates, with that template's slug; hand-made and archived rows are never returned. */
  async findTemplateMadeBySlugs(
    slugs: string[],
  ): Promise<Array<SearchProvider & { template: { slug: string } | null }>> {
    return this.prisma.orm.public.SearchProvider.where({ archivedAt: null })
      .where((provider) => provider.template.some((template) => template.slug.in(slugs)))
      .include('template', (template) => template.select('slug'))
      .all();
  }

  async findActiveByVendor(vendor: string): Promise<SearchProvider[]> {
    return this.prisma.orm.public.SearchProvider.where({ vendor, archivedAt: null }).all();
  }

  async countRuns(providerId: string): Promise<number> {
    return this.prisma.orm.public.SearchRun.where({ providerId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Sets the out-of-credit mark only when it is not set yet; true for the one caller that set it (one notice per event). */
  async markCreditExhausted(id: string, at: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.SearchProvider.where({
      id,
      creditExhaustedAt: null,
    }).updateAndCount({ creditExhaustedAt: at });
    return result === 1;
  }

  /**
   * Takes the rows whose out-of-credit mark is older than `cutoff` for one recheck: each is re-stamped with `now` only if
   * nobody re-stamped it first, so with several processes exactly one of them rechecks a row per interval. The new stamp
   * is also the wait before the next recheck of a row that is still empty.
   */
  async claimCreditRechecks(cutoff: Date, now: Date): Promise<SearchProvider[]> {
    const stale = await this.prisma.orm.public.SearchProvider.where({ archivedAt: null })
      .where((provider) =>
        and(provider.creditExhaustedAt.isNotNull(), provider.creditExhaustedAt.lte(cutoff)),
      )
      .all();
    const claimed: SearchProvider[] = [];
    for (const row of stale) {
      const result = await this.prisma.orm.public.SearchProvider.where({
        id: row.id,
        creditExhaustedAt: row.creditExhaustedAt,
      }).updateAndCount({ creditExhaustedAt: now });
      if (result === 1) {
        claimed.push(row);
      }
    }
    return claimed;
  }

  /** Several rows changed together: all or none. */
  async updateAll(
    changes: Array<{ id: string; data: SearchProviderUpdateInput }>,
  ): Promise<SearchProvider[]> {
    return this.prisma.transaction(async (tx) => {
      const updated: SearchProvider[] = [];
      for (const { id, data } of changes) {
        const row = await tx.orm.public.SearchProvider.where({ id }).updateFirst(data);
        updated.push(requireRow(row, 'SearchProvider'));
      }
      return updated;
    });
  }

  async update(id: string, data: SearchProviderUpdateInput): Promise<SearchProvider> {
    return this.prisma.orm.public.SearchProvider.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'SearchProvider'));
  }

  async delete(id: string): Promise<SearchProvider> {
    return this.prisma.orm.public.SearchProvider.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'SearchProvider'));
  }
}
