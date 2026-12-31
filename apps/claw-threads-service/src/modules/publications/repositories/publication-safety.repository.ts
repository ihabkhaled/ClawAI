import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import {
  PublicationSafetyStatus,
  PublicationStatus,
  RevisionReviewStatus,
} from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { latestRevisionContentSchema } from '../schemas/latest-revision-content.schema';
import { safetyConsentsSchema } from '../schemas/safety-consents.schema';
import type {
  PublicationSafetyConsent,
  ResolvableRevision,
  ResolvedRevisionInput,
} from '../types/publication-safety-resolution.types';
import { hashPublicationContent } from '../utilities/publication-content-hash.utility';
import { derivePublicationTitle } from '../utilities/publication-title.utility';

/** The owner's way past a sensitive-details block; every read and write is owner-scoped. */
@Injectable()
export class PublicationSafetyRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findConsentHashes(publicationId: string, ownerId: string): Promise<Set<string>> {
    const found = await this.prisma.orm.public.ThreadPublication.where({
      id: publicationId,
      ownerId,
    })
      .select('safetyConsents')
      .first();
    return new Set(safetyConsentsSchema.parse(found?.safetyConsents ?? []).map(({ hash }) => hash));
  }

  async findResolvableRevision(
    publicationId: string,
    ownerId: string,
  ): Promise<ResolvableRevision | null> {
    const found = await this.prisma.orm.public.ThreadPublicationRevision.where({ publicationId })
      .where((revision) =>
        revision.publication.some((publication) =>
          and(publication.ownerId.eq(ownerId), publication.status.neq(PublicationStatus.REVOKED)),
        ),
      )
      .select('id', 'content', 'safetyStatus', 'judgeScore', 'criticScore', 'validatedAt')
      .orderBy((revision) => revision.revision.desc())
      .first();
    const content = latestRevisionContentSchema.safeParse(found?.content);
    if (!found || !content.success) return null;
    const reviewed = found.validatedAt !== null;
    return {
      id: found.id,
      safetyApproved: found.safetyStatus === PublicationSafetyStatus.APPROVED,
      judgeScore: reviewed ? found.judgeScore : null,
      criticScore: reviewed ? found.criticScore : null,
      markdown: content.data.markdown,
      citations: content.data.citations,
      gapsDisclosed: content.data.gapsDisclosed === true,
    };
  }

  async addConsents(
    publicationId: string,
    ownerId: string,
    consents: PublicationSafetyConsent[],
  ): Promise<void> {
    await this.prisma.transaction((tx) =>
      this.appendConsents(tx, publicationId, ownerId, consents),
    );
  }

  /**
   * A new approved revision from the blocked one, which stays as it was. Null when a newer
   * revision appeared meanwhile; a repeated key answers the revision it already made.
   */
  async createResolvedRevision(
    publicationId: string,
    ownerId: string,
    input: ResolvedRevisionInput,
  ): Promise<{ revisionId: string } | null> {
    return this.prisma.transaction(async (tx) => {
      const repeated = await tx.orm.public.ThreadPublicationRevision.where({
        editIdempotencyKey: input.idempotencyKey,
      })
        .where((revision) => revision.publication.some({ id: publicationId, ownerId }))
        .select('id')
        .first();
      if (repeated) return { revisionId: repeated.id };
      const latest = await tx.orm.public.ThreadPublicationRevision.where({ publicationId })
        .where((revision) => revision.publication.some({ ownerId }))
        .select('id', 'revision')
        .orderBy((revision) => revision.revision.desc())
        .first();
      if (latest?.id !== input.baseRevisionId) return null;
      await this.appendConsents(tx, publicationId, ownerId, input.consents);
      await tx.orm.public.ThreadPublicationRevision.where({
        publicationId,
        reviewStatus: RevisionReviewStatus.READY_FOR_REVIEW,
      }).updateAndCount({ reviewStatus: RevisionReviewStatus.STALE, indexEligible: false });
      const created = await tx.orm.public.ThreadPublicationRevision.select('id').create({
        publicationId,
        revision: latest.revision + 1,
        title: derivePublicationTitle(input.content.markdown),
        content: input.content,
        contentHash: hashPublicationContent(input.content),
        editIdempotencyKey: input.idempotencyKey,
        reviewStatus: RevisionReviewStatus.READY_FOR_REVIEW,
        judgeScore: input.judgeScore,
        criticScore: input.criticScore,
        validatedAt: new Date(),
        safetyStatus: PublicationSafetyStatus.APPROVED,
        safetyReasons: [],
        indexEligible: true,
      });
      await tx.orm.public.ThreadPublication.where({
        id: publicationId,
        ownerId,
        status: PublicationStatus.DRAFT,
      }).updateAndCount({ status: PublicationStatus.READY_FOR_REVIEW });
      return { revisionId: created.id };
    });
  }

  private async appendConsents(
    tx: PrismaSession,
    publicationId: string,
    ownerId: string,
    consents: PublicationSafetyConsent[],
  ): Promise<void> {
    if (consents.length === 0) return;
    const found = await tx.orm.public.ThreadPublication.where({ id: publicationId, ownerId })
      .select('safetyConsents')
      .first();
    const stored = safetyConsentsSchema.parse(found?.safetyConsents ?? []);
    const known = new Set(stored.map(({ hash }) => hash));
    await tx.orm.public.ThreadPublication.where({ id: publicationId, ownerId }).updateAndCount({
      safetyConsents: [...stored, ...consents.filter(({ hash }) => !known.has(hash))],
    });
  }
}
