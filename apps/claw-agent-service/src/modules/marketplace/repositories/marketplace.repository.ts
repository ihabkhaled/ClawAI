import { or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import type {
  MarketplaceListing,
  MarketplaceListingCreateInput,
  MarketplaceListingStatus,
} from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import type { ListListingsQueryDto } from '../dto/publish-listing.dto';
import type { PaginatedListings } from '../types/marketplace.types';

@Injectable()
export class MarketplaceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createListing(data: MarketplaceListingCreateInput): Promise<MarketplaceListing> {
    return this.prisma.orm.public.MarketplaceListing.create(data);
  }

  async findListingById(id: string): Promise<MarketplaceListing | null> {
    return this.prisma.orm.public.MarketplaceListing.where({ id }).first();
  }

  async listPublishedListings(query: ListListingsQueryDto): Promise<PaginatedListings> {
    const matching = this.published(query.search);
    const [data, count] = await Promise.all([
      matching
        .orderBy([(listing) => listing.installs.desc(), (listing) => listing.createdAt.desc()])
        .offset((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .all(),
      matching.aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { data, total: count.total, page: query.page, pageSize: query.pageSize };
  }

  async incrementInstalls(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.MarketplaceListing.where({ id }).updateFirst(
        (listing, { fns }) => ({
          installs: fns.add(listing.installs, 1),
        }),
      ),
      'MarketplaceListing',
    );
  }

  async recordInstall(listingId: string, userId: string, recipeId: string | null): Promise<void> {
    await this.prisma.orm.public.MarketplaceInstall.upsert({
      create: { listingId, userId, recipeId },
      update: { recipeId },
      conflictOn: ['listingId', 'userId'],
    });
  }

  // V2 Stream 06 — publisher portal: listings owned by a user.
  async listForPublisher(
    publisherUserId: string,
    page: number,
    pageSize: number,
  ): Promise<{ data: MarketplaceListing[]; total: number }> {
    const matching = this.prisma.orm.public.MarketplaceListing.where({ publisherUserId });
    const [data, count] = await Promise.all([
      matching
        .orderBy((listing) => listing.createdAt.desc())
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .all(),
      matching.aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { data, total: count.total };
  }

  // V2 Stream 06 — publisher unpublish (sets status=HIDDEN, keeps installs intact).
  async setListingStatus(
    id: string,
    publisherUserId: string,
    status: MarketplaceListingStatus,
  ): Promise<MarketplaceListing | null> {
    const row = await this.prisma.orm.public.MarketplaceListing.where({
      id,
      publisherUserId,
    }).updateAndCount({ status });
    return row === 0 ? null : this.findListingById(id);
  }

  private published(search: string | undefined): PrismaModels['MarketplaceListing'] {
    const published = this.prisma.orm.public.MarketplaceListing.where({ status: 'PUBLISHED' });
    const pattern = search === undefined || search.length === 0 ? null : containsPattern(search);
    return pattern === null
      ? published
      : published.where((listing) =>
          or(listing.name.ilike(pattern), listing.description.ilike(pattern)),
        );
  }
}
