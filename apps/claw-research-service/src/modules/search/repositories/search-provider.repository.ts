import { Injectable } from '@nestjs/common';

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

  async findFirstEnabled(): Promise<SearchProvider | null> {
    return (await this.findEnabled())[0] ?? null;
  }

  /** The rows search may ask: enabled, ACTIVE, not archived, not out of credit, and with a key where one is needed. */
  async findEnabled(): Promise<SearchProvider[]> {
    const rows = await this.prisma.searchProvider.findMany({
      where: { enabled: true, status: 'ACTIVE', archivedAt: null },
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
