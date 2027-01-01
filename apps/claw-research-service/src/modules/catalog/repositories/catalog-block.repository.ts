import { or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { escapeLike } from '../../../common/utilities/sql-like.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ResearchBlockedDomain } from '../../../generated/prisma';

@Injectable()
export class CatalogBlockRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(take: number): Promise<ResearchBlockedDomain[]> {
    return this.prisma.orm.public.ResearchBlockedDomain.orderBy((domain) => domain.domain.asc())
      .limit(take)
      .all();
  }

  findByDomain(domain: string): Promise<ResearchBlockedDomain | null> {
    return this.prisma.orm.public.ResearchBlockedDomain.where({ domain }).first();
  }

  findById(id: string): Promise<ResearchBlockedDomain | null> {
    return this.prisma.orm.public.ResearchBlockedDomain.where({ id }).first();
  }

  create(data: {
    domain: string;
    reason: string;
    reference: string | null;
    createdBy: string;
  }): Promise<ResearchBlockedDomain> {
    return this.prisma.orm.public.ResearchBlockedDomain.create(data);
  }

  /** Drops the cached page text of the domain and its subdomains; returns how many pages went. */
  async purgeCachedPages(domain: string): Promise<number> {
    return this.prisma.orm.public.PageCache.where((cache) =>
      or(
        cache.url.like(`https://${escapeLike(domain)}/%`),
        cache.url.like(`http://${escapeLike(domain)}/%`),
        cache.url.like(`%.${escapeLike(domain)}/%`),
      ),
    ).deleteAndCount();
  }

  delete(id: string): Promise<ResearchBlockedDomain> {
    return this.prisma.orm.public.ResearchBlockedDomain.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'ResearchBlockedDomain'));
  }
}
