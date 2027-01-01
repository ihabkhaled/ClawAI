import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { withRelation } from '@claw/shared-utilities';

import { PublicationChangeRequestStatus, PublicationStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  CHANGE_REQUEST_CREDIT_LIMIT,
  CHANGE_REQUEST_LIST_LIMIT,
  CHANGE_REQUEST_VIEW_COLUMNS,
} from '../constants/publication-change-request.constants';
import { PUBLIC_REVISION_WHERE } from '../constants/public-revision.constants';
import type {
  ChangeDecisionContext,
  MyChangeRequestView,
  OwnerChangeRequestRecord,
  PublicationViewerOwnership,
} from '../types/publication-community.types';
import { publicPublications } from '../utilities/public-publication-where.utility';
import { readablePublicationTitle } from '../utilities/publication-readable-title.utility';

/**
 * Reads and the one status move that belong to the owner review, "My suggestions" and the public
 * credit line for reader suggestions. Writes that create or decide a suggestion stay in
 * PublicationsRepository next to the rest of the publication rules.
 */
@Injectable()
export class PublicationChangeRequestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Every suggestion for one publication, newest first; null when the caller does not own it. */
  async findForOwner(
    publicationId: string,
    ownerId: string,
  ): Promise<OwnerChangeRequestRecord[] | null> {
    const publication = await this.prisma.orm.public.ThreadPublication.where({
      id: publicationId,
      ownerId,
    })
      .select('id')
      .first();
    return publication
      ? this.prisma.orm.public.ThreadPublicationChangeRequest.where({ publicationId })
          .select(...CHANGE_REQUEST_VIEW_COLUMNS, 'requesterId')
          .orderBy([(request) => request.createdAt.desc(), (request) => request.id.desc()])
          .limit(CHANGE_REQUEST_LIST_LIMIT)
          .all()
      : null;
  }

  /** The signed-in person's own suggestions with the Thread each one is about. */
  async findMine(requesterId: string): Promise<MyChangeRequestView[]> {
    const rows = await this.prisma.orm.public.ThreadPublicationChangeRequest.where({ requesterId })
      .select('id', 'suggestion', 'status', 'ownerResponse', 'createdAt', 'updatedAt')
      .include('publication', (publication) =>
        publication.select('slug', 'status').include('revisions', (revisions) =>
          revisions
            .select('title', 'content')
            .orderBy((revision) => revision.revision.desc())
            .limit(1),
        ),
      )
      .orderBy([(request) => request.createdAt.desc(), (request) => request.id.desc()])
      .limit(CHANGE_REQUEST_LIST_LIMIT)
      .all();
    return rows.map((found) => {
      const { publication, ...row } = withRelation(found, 'publication');
      return {
        ...row,
        thread: {
          slug: publication.slug,
          title: readablePublicationTitle(
            publication.revisions[0]?.title ?? '',
            publication.revisions[0]?.content,
          ),
          isPublic: publication.status === PublicationStatus.PUBLISHED,
        },
      };
    });
  }

  /** Who the viewer is to a public Thread; only an owner gets the id and the open-request count. */
  async findViewerOwnership(slug: string, viewerId: string): Promise<PublicationViewerOwnership> {
    const publication = await publicPublications(this.prisma.orm.public, slug)
      .where({ ownerId: viewerId })
      .select('id')
      .first();
    if (!publication) return { isOwner: false };
    const pendingChangeRequests = (
      await this.prisma.orm.public.ThreadPublicationChangeRequest.where({
        publicationId: publication.id,
        status: PublicationChangeRequestStatus.PENDING,
      }).aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return { isOwner: true, publicationId: publication.id, pendingChangeRequests };
  }

  /**
   * People whose suggestion the owner accepted or applied, for the public credit line. Only those
   * two statuses are ever selected: a pending or declined suggestion is never readable here.
   * Null when the Thread is not public.
   */
  async findPublicCreditIds(slug: string): Promise<string[] | null> {
    const publication = await publicPublications(this.prisma.orm.public, slug).select('id').first();
    if (!publication) return null;
    const rows = await this.prisma.orm.public.ThreadPublicationChangeRequest.where({
      publicationId: publication.id,
    })
      .where((request) =>
        and(
          request.status.in([
            PublicationChangeRequestStatus.ACCEPTED,
            PublicationChangeRequestStatus.APPLIED,
          ]),
          request.requesterId.isNotNull(),
        ),
      )
      .select('requesterId')
      .orderBy([(request) => request.updatedAt.desc(), (request) => request.id.desc()])
      .limit(CHANGE_REQUEST_CREDIT_LIMIT * 5)
      .all();
    const ids: string[] = [];
    for (const { requesterId } of rows) {
      if (requesterId !== null && !ids.includes(requesterId)) ids.push(requesterId);
      if (ids.length >= CHANGE_REQUEST_CREDIT_LIMIT) break;
    }
    return ids;
  }

  /** What a decision notice needs: the request, its requester, and the Thread's slug and title. */
  async findDecisionContext(requestId: string): Promise<ChangeDecisionContext | null> {
    const row = await this.prisma.orm.public.ThreadPublicationChangeRequest.where({ id: requestId })
      .select('id', 'requesterId', 'suggestion', 'status')
      .include('publication', (publication) =>
        publication.select('id', 'slug', 'ownerId').include('revisions', (revisions) =>
          revisions
            .select('title', 'content')
            .orderBy((revision) => revision.revision.desc())
            .limit(1),
        ),
      )
      .first();
    if (!row) return null;
    const { publication } = withRelation(row, 'publication');
    return {
      requestId: row.id,
      requesterId: row.requesterId,
      suggestion: row.suggestion,
      status: row.status,
      publication: {
        id: publication.id,
        slug: publication.slug,
        ownerId: publication.ownerId,
        title: readablePublicationTitle(
          publication.revisions[0]?.title ?? '',
          publication.revisions[0]?.content,
        ),
      },
    };
  }

  /**
   * After the owner publishes: every ACCEPTED suggestion that the live revision now contains becomes
   * APPLIED. A suggestion accepted with a revised article counts once the live revision is that
   * revision or a later one; one the owner edits themselves counts once a revision newer than the
   * acceptance is live. A repeated publish of an older revision therefore applies nothing. Returns
   * the ids that moved.
   */
  async markAcceptedApplied(publicationId: string): Promise<string[]> {
    const live = await this.prisma.orm.public.ThreadPublicationRevision.where({
      publicationId,
      ...PUBLIC_REVISION_WHERE,
    })
      .select('revision', 'createdAt')
      .orderBy((revision) => revision.revision.desc())
      .first();
    if (!live) return [];
    const accepted = await this.prisma.orm.public.ThreadPublicationChangeRequest.where({
      publicationId,
      status: PublicationChangeRequestStatus.ACCEPTED,
    })
      .select('id', 'acceptedRevisionId', 'updatedAt')
      .all();
    if (accepted.length === 0) return [];
    const revisionIds = accepted
      .map((request) => request.acceptedRevisionId)
      .filter((id): id is string => id !== null);
    const revisions =
      revisionIds.length === 0
        ? []
        : await this.prisma.orm.public.ThreadPublicationRevision.where({ publicationId })
            .where((revision) => revision.id.in(revisionIds))
            .select('id', 'revision')
            .all();
    const numberOf = new Map(revisions.map((revision) => [revision.id, revision.revision]));
    const eligible = accepted
      .filter((request) => {
        if (request.acceptedRevisionId === null) return live.createdAt >= request.updatedAt;
        const acceptedNumber = numberOf.get(request.acceptedRevisionId);
        return acceptedNumber !== undefined && live.revision >= acceptedNumber;
      })
      .map((request) => request.id);
    if (eligible.length === 0) return [];
    await this.prisma.orm.public.ThreadPublicationChangeRequest.where({
      publicationId,
      status: PublicationChangeRequestStatus.ACCEPTED,
    })
      .where((request) => request.id.in(eligible))
      .updateAndCount({ status: PublicationChangeRequestStatus.APPLIED });
    return eligible;
  }
}
