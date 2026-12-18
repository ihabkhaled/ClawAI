import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchBlockedDomain } from '../../../generated/prisma';

@Injectable()
export class CatalogBlockRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(take: number): Promise<ResearchBlockedDomain[]> {
    return this.prisma.researchBlockedDomain.findMany({ orderBy: { domain: 'asc' }, take });
  }

  findByDomain(domain: string): Promise<ResearchBlockedDomain | null> {
    return this.prisma.researchBlockedDomain.findUnique({ where: { domain } });
  }

  findById(id: string): Promise<ResearchBlockedDomain | null> {
    return this.prisma.researchBlockedDomain.findUnique({ where: { id } });
  }

  create(data: {
    domain: string;
    reason: string;
    reference: string | null;
    createdBy: string;
  }): Promise<ResearchBlockedDomain> {
    return this.prisma.researchBlockedDomain.create({ data });
  }

  /** Drops the cached page text of the domain and its subdomains; returns how many pages went. */
  async purgeCachedPages(domain: string): Promise<number> {
    const result = await this.prisma.pageCache.deleteMany({
      where: {
        OR: [
          { url: { startsWith: `https://${domain}/` } },
          { url: { startsWith: `http://${domain}/` } },
          { url: { contains: `.${domain}/` } },
        ],
      },
    });
    return result.count;
  }

  delete(id: string): Promise<ResearchBlockedDomain> {
    return this.prisma.researchBlockedDomain.delete({ where: { id } });
  }
}
