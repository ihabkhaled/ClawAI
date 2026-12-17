import { Injectable } from '@nestjs/common';

import { CHAT_REACHABLE } from '../constants/chat-reachable.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { isAskableProvider } from '../utilities/provider-askable.utility';
import type { Prisma, SearchProvider } from '../../../generated/prisma';

@Injectable()
export class SearchProviderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.SearchProviderCreateInput): Promise<SearchProvider> {
    return this.prisma.searchProvider.create({ data });
  }

  async findById(id: string): Promise<SearchProvider | null> {
    return this.prisma.searchProvider.findUnique({ where: { id } });
  }

  async findByName(name: string): Promise<SearchProvider | null> {
    return this.prisma.searchProvider.findUnique({ where: { name } });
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
    const rows = await this.prisma.searchProvider.findMany({
      where: { ...CHAT_REACHABLE, enabled: true, status: 'ACTIVE', archivedAt: null },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.filter((row) => isAskableProvider(row));
  }

  /**
   * The search rows a Deep research job may ask: every enabled, ACTIVE, not archived row that answers web searches
   * (`deepResearchOnly` rows included, an actor row never), except one the vendor said is out of credit. Rank order.
   */
  async findForDeepResearch(): Promise<SearchProvider[]> {
    const rows = await this.prisma.searchProvider.findMany({
      where: {
        enabled: true,
        status: 'ACTIVE',
        purpose: 'SEARCH',
        kind: { not: 'ACTOR_RUN' },
        archivedAt: null,
        creditExhaustedAt: null,
      },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.filter((row) => isAskableProvider(row));
  }

  /** The enabled vendor rows (paid reads of public content): job-only rows, for Deep research jobs only. */
  async findEnabledVendorRows(): Promise<SearchProvider[]> {
    const rows = await this.prisma.searchProvider.findMany({
      where: {
        enabled: true,
        status: 'ACTIVE',
        archivedAt: null,
        OR: [{ purpose: 'PLATFORM_READ' }, { deepResearchOnly: true }, { kind: 'ACTOR_RUN' }],
      },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.filter((row) => isAskableProvider(row));
  }

  /** Every row an admin works with: archived rows are never listed. */
  async list(): Promise<SearchProvider[]> {
    return this.prisma.searchProvider.findMany({
      where: { archivedAt: null },
      orderBy: [{ priority: 'asc' }, { name: 'asc' }],
    });
  }

  async findManyByNames(names: string[]): Promise<SearchProvider[]> {
    return this.prisma.searchProvider.findMany({ where: { name: { in: names } } });
  }

  /** Rows made from one of the given templates, with that template's slug; hand-made and archived rows are never returned. */
  async findTemplateMadeBySlugs(
    slugs: string[],
  ): Promise<Array<SearchProvider & { template: { slug: string } | null }>> {
    return this.prisma.searchProvider.findMany({
      where: { archivedAt: null, template: { slug: { in: slugs } } },
      include: { template: { select: { slug: true } } },
    });
  }

  async findActiveByVendor(vendor: string): Promise<SearchProvider[]> {
    return this.prisma.searchProvider.findMany({ where: { vendor, archivedAt: null } });
  }

  async countRuns(providerId: string): Promise<number> {
    return this.prisma.searchRun.count({ where: { providerId } });
  }

  /** Sets the out-of-credit mark only when it is not set yet; true for the one caller that set it (one notice per event). */
  async markCreditExhausted(id: string, at: Date): Promise<boolean> {
    const result = await this.prisma.searchProvider.updateMany({
      where: { id, creditExhaustedAt: null },
      data: { creditExhaustedAt: at },
    });
    return result.count === 1;
  }

  /**
   * Takes the rows whose out-of-credit mark is older than `cutoff` for one recheck: each is re-stamped with `now` only if
   * nobody re-stamped it first, so with several processes exactly one of them rechecks a row per interval. The new stamp
   * is also the wait before the next recheck of a row that is still empty.
   */
  async claimCreditRechecks(cutoff: Date, now: Date): Promise<SearchProvider[]> {
    const stale = await this.prisma.searchProvider.findMany({
      where: { archivedAt: null, creditExhaustedAt: { not: null, lte: cutoff } },
    });
    const claimed: SearchProvider[] = [];
    for (const row of stale) {
      const result = await this.prisma.searchProvider.updateMany({
        where: { id: row.id, creditExhaustedAt: row.creditExhaustedAt },
        data: { creditExhaustedAt: now },
      });
      if (result.count === 1) {
        claimed.push(row);
      }
    }
    return claimed;
  }

  /** Several rows changed together: all or none. */
  async updateAll(
    changes: Array<{ id: string; data: Prisma.SearchProviderUpdateInput }>,
  ): Promise<SearchProvider[]> {
    return this.prisma.$transaction(
      changes.map(({ id, data }) => this.prisma.searchProvider.update({ where: { id }, data })),
    );
  }

  async update(id: string, data: Prisma.SearchProviderUpdateInput): Promise<SearchProvider> {
    return this.prisma.searchProvider.update({ where: { id }, data });
  }

  async delete(id: string): Promise<SearchProvider> {
    return this.prisma.searchProvider.delete({ where: { id } });
  }
}
