import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  PublicationSafetyStatus,
  PublicationStatus,
  RevisionReviewStatus,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { PublicationViewCounts } from '../types/publication-view.types';

@Injectable()
export class PublicationViewsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Counts one view of a PUBLIC publication (published, owner-approved, safe, indexable;
   * the same fail-closed rule as every public read). A repeat from the same visitor key
   * inside the window is not counted. A signed-in reader is also counted once, ever.
   * Returns null when the slug is not a public publication.
   */
  async recordView(input: {
    slug: string;
    viewerHash: string;
    readerHash: string | null;
    windowStart: Date;
  }): Promise<PublicationViewCounts | null> {
    return this.prisma.transaction(async (transaction) => {
      const publication = await transaction.orm.public.ThreadPublication.where({
        slug: input.slug,
        status: PublicationStatus.PUBLISHED,
      })
        .where((candidate) =>
          candidate.revisions.some({
            reviewStatus: RevisionReviewStatus.OWNER_APPROVED,
            safetyStatus: PublicationSafetyStatus.APPROVED,
            indexEligible: true,
          }),
        )
        .select('id', 'viewCount', 'readerCount')
        .first();
      if (!publication) return null;

      const repeat = await transaction.orm.public.ThreadPublicationView.where({
        publicationId: publication.id,
        viewerHash: input.viewerHash,
      })
        .where((view) => view.createdAt.gte(input.windowStart))
        .select('id')
        .first();
      let viewCount = publication.viewCount;
      if (!repeat) {
        await transaction.orm.public.ThreadPublicationView.create({
          publicationId: publication.id,
          viewerHash: input.viewerHash,
        });
        viewCount = requireRow(
          await transaction.orm.public.ThreadPublication.where({ id: publication.id })
            .select('viewCount')
            .updateFirst((counted, { fns }) => ({
              viewCount: fns.add(counted.viewCount, 1),
            })),
          'ThreadPublication',
        ).viewCount;
      }

      let readerCount = publication.readerCount;
      if (input.readerHash !== null) {
        const created = await transaction.orm.public.ThreadPublicationReader.createAndCount(
          [{ publicationId: publication.id, readerHash: input.readerHash }],
          { onConflict: 'skip' },
        );
        if (created > 0) {
          readerCount = requireRow(
            await transaction.orm.public.ThreadPublication.where({ id: publication.id })
              .select('readerCount')
              .updateFirst((counted, { fns }) => ({
                readerCount: fns.add(counted.readerCount, 1),
              })),
            'ThreadPublication',
          ).readerCount;
        }
      }
      return { viewCount, readerCount };
    });
  }

  /** The counts of a public publication without counting anything (for crawlers). */
  async readCounts(slug: string): Promise<PublicationViewCounts | null> {
    const publication = await this.prisma.orm.public.ThreadPublication.where({
      slug,
      status: PublicationStatus.PUBLISHED,
    })
      .where((candidate) =>
        candidate.revisions.some({
          reviewStatus: RevisionReviewStatus.OWNER_APPROVED,
          safetyStatus: PublicationSafetyStatus.APPROVED,
          indexEligible: true,
        }),
      )
      .select('viewCount', 'readerCount')
      .first();
    return publication;
  }

  /** Drops raw view rows older than the cutoff. The counters on the publication stay. */
  async purgeViewsBefore(cutoff: Date): Promise<number> {
    const result = await this.prisma.orm.public.ThreadPublicationView.where((view) =>
      view.createdAt.lt(cutoff),
    ).deleteAndCount();
    return result;
  }
}
