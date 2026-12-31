import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { withRelation } from '@claw/shared-utilities';
import { createHash, randomUUID } from 'node:crypto';
import {
  PublicationCommentStatus,
  PublicationGenerationState,
  PublicationReactionValue,
  PublicationReportStatus,
  PublicationSafetyStatus,
  PublicationStatus,
  RevisionReviewStatus,
} from '../../../generated/prisma';
import { z } from 'zod';
import type { Locale } from '@claw/shared-types';

import { PublicationReportResolution } from '../../../common/enums/publication-report-resolution.enum';
import type { PrismaModels } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  MIN_PUBLICATION_CRITIC_SCORE,
  MIN_PUBLICATION_JUDGE_SCORE,
} from '../constants/publication-review.constants';
import { OWNER_DELETABLE_PUBLICATION_STATUSES } from '../constants/publication-generation-owner.constants';
import {
  PUBLISH_RACE_PASSES,
  PUBLISHABLE_REVIEW_STATUSES,
  PUBLISHABLE_REVISION_WHERE,
  REPUBLISHABLE_STATUSES,
} from '../constants/publication-publish.constants';
import {
  SERIALIZATION_RETRY_ATTEMPTS,
  SERIALIZATION_RETRY_BASE_DELAY_MS,
} from '../constants/generation-concurrency.constants';
import { withSerializationRetry } from '../../../common/utilities/with-serialization-retry.utility';
import { OWNER_LIST_REVISION_WINDOW } from '../constants/publication-owner-list.constants';
import { latestRevisionContentSchema } from '../schemas/latest-revision-content.schema';
import { hashPublicationContent } from '../utilities/publication-content-hash.utility';
import type {
  LatestRevisionDraft,
  OwnedPublicationListItem,
} from '../types/owner-publication.types';
import {
  isPlaceholderTitle,
  resolvePublicationTitle,
} from '../utilities/publication-readable-title.utility';
import { UNTITLED_PUBLICATION_TITLE } from '../constants/publication-title.constants';
import { pickOwnerListTitle } from '../utilities/owner-list-title.utility';
import type { NotificationPublicationTarget } from '../types/thread-notification.types';
import type {
  EditedRevisionRecord,
  NewPublicationMetadata,
  OwnedRevisionReviewRecord,
  PublicationExport,
  PublicationStartIdentity,
  PublicPublicationDiscoveryItem,
  PublicPublicationRecord,
  PublicPublicationSitemapItem,
  PublishedPublication,
  PublishOutcome,
} from '../types/publication.types';
import type { EditPublicationRevisionDto } from '../dto/edit-publication-revision.dto';
import type { PublicationSafetyResult } from '../types/publication-safety.types';
import type { CreatePublicationChangeRequestDto } from '../dto/create-publication-change-request.dto';
import type { CreatePublicationReportDto } from '../dto/create-publication-report.dto';
import type { ResolvePublicationChangeRequestDto } from '../dto/resolve-publication-change-request.dto';
import type { SetPublicationReactionDto } from '../dto/set-publication-reaction.dto';
import {
  MAX_PENDING_CHANGE_REQUESTS_PER_PUBLICATION,
  MAX_PENDING_CHANGE_REQUESTS_PER_USER,
} from '../constants/publication-change-request.constants';
import type {
  CreateChangeRequestOutcome,
  ModerationReportView,
  PublicationChangeRequestView,
  PublicationReactionSummary,
} from '../types/publication-community.types';
import {
  publicPublications,
  visiblePublications,
} from '../utilities/public-publication-where.utility';
import { PUBLIC_REVISION_WHERE } from '../constants/public-revision.constants';
import { evaluatePublicationSafety } from '../utilities/publication-safety.utility';
import {
  derivePublicationSlug,
  derivePublicationTitle,
} from '../utilities/publication-title.utility';
import { resolveCitationMarkers } from '../utilities/citation-marker.utility';
import { publicationExcerpt } from '../utilities/publication-excerpt.utility';

@Injectable()
export class PublicationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findOwnedPublications(ownerId: string): Promise<OwnedPublicationListItem[]> {
    const publications = await this.prisma.orm.public.ThreadPublication.where({ ownerId })
      .select('id', 'status', 'slug', 'updatedAt')
      .include('changeRequests', (requests) => requests.where({ status: 'PENDING' }).count())
      .include('revisions', (revisions) =>
        revisions
          .select('title', 'reviewStatus', 'safetyStatus', 'indexEligible')
          .orderBy((revision) => revision.revision.desc())
          .limit(OWNER_LIST_REVISION_WINDOW),
      )
      .orderBy((publication) => publication.updatedAt.desc())
      .limit(50)
      .all();
    const items = publications.map(({ revisions, changeRequests, ...publication }) => ({
      ...publication,
      pendingChangeRequests: changeRequests,
      ...pickOwnerListTitle(revisions),
    }));
    return this.resolvePlaceholderTitles(items);
  }

  /** Rows whose title is still the placeholder show the title derived from the newest such article. */
  private async resolvePlaceholderTitles(
    items: OwnedPublicationListItem[],
  ): Promise<OwnedPublicationListItem[]> {
    const pending = items.filter((item) => item.title !== null && isPlaceholderTitle(item.title));
    if (pending.length === 0) return items;
    const rows = await this.prisma.orm.public.ThreadPublicationRevision.where((revision) =>
      and(
        revision.publicationId.in(pending.map(({ id }) => id)),
        revision.title.eq(UNTITLED_PUBLICATION_TITLE),
      ),
    )
      .select('publicationId', 'title', 'content')
      .orderBy([(revision) => revision.publicationId.asc(), (revision) => revision.revision.desc()])
      .distinctOn('publicationId')
      .all();
    const derived = new Map(
      rows.map((row) => [row.publicationId, resolvePublicationTitle(row.title, row.content)]),
    );
    return items.map((item) => ({ ...item, title: derived.get(item.id) ?? item.title }));
  }

  /**
   * Creates the owner's publication for a freshly queued job, or returns the one that already
   * points at that job. A write conflict (two starts landing together) is retried a few times
   * before it can reach the caller as a 500.
   */
  async createQueuedPublication(
    ownerId: string,
    generationJobId: string,
    metadata: NewPublicationMetadata,
    identity?: PublicationStartIdentity,
  ): Promise<{ id: string; slug: string; ownerId: string } | null> {
    return withSerializationRetry(
      () => this.createQueuedPublicationOnce(ownerId, generationJobId, metadata, identity),
      SERIALIZATION_RETRY_ATTEMPTS,
      SERIALIZATION_RETRY_BASE_DELAY_MS,
    );
  }

  /** The owner's publication that a start with this key already created, if any. */
  async findStartByKey(
    ownerId: string,
    keyHash: string,
  ): Promise<{ id: string; generationJobId: string; requestHash: string | null } | null> {
    const found = await this.prisma.orm.public.ThreadPublication.where({
      ownerId,
      startKeyHash: keyHash,
    })
      .where((publication) => publication.generationJobId.isNotNull())
      .select('id', 'generationJobId', 'startRequestHash')
      .first();
    return found?.generationJobId
      ? {
          id: found.id,
          generationJobId: found.generationJobId,
          requestHash: found.startRequestHash,
        }
      : null;
  }

  /** The owner's newest draft publications and the job each points at: the only ones that can be running. */
  async findDraftJobs(
    ownerId: string,
    limit: number,
  ): Promise<Array<{ publicationId: string; jobId: string }>> {
    const drafts = await this.prisma.orm.public.ThreadPublication.where({
      ownerId,
      status: PublicationStatus.DRAFT,
    })
      .where((publication) => publication.generationJobId.isNotNull())
      .select('id', 'generationJobId')
      .orderBy((publication) => publication.createdAt.desc())
      .limit(limit)
      .all();
    return drafts.flatMap(({ id, generationJobId }) =>
      generationJobId ? [{ publicationId: id, jobId: generationJobId }] : [],
    );
  }

  /** True when any publication or edit review here points at this generation job. */
  async isJobReferenced(jobId: string): Promise<boolean> {
    const [publication, revision] = await Promise.all([
      this.prisma.orm.public.ThreadPublication.where({ generationJobId: jobId })
        .select('id')
        .first(),
      this.prisma.orm.public.ThreadPublicationRevision.where({ revalidationJobId: jobId })
        .select('id')
        .first(),
    ]);
    return publication !== null || revision !== null;
  }

  private createQueuedPublicationOnce(
    ownerId: string,
    generationJobId: string,
    metadata: NewPublicationMetadata,
    identity: PublicationStartIdentity | undefined,
  ): Promise<{ id: string; slug: string; ownerId: string } | null> {
    return this.prisma.transaction(
      async (transaction) => {
        const accountHash = createHash('sha256').update(ownerId).digest('hex');
        const deleted = await transaction.orm.public.ThreadDeletedAccount.where({ accountHash })
          .select('accountHash')
          .first();
        if (deleted) return null;

        const publication = await transaction.orm.public.ThreadPublication.select(
          'id',
          'slug',
          'ownerId',
        ).upsert({
          create: {
            ownerId,
            generationJobId,
            slug: randomUUID(),
            contentLocale: metadata.contentLocale,
            publicationType: metadata.publicationType,
            startKeyHash: identity?.keyHash ?? null,
            startRequestHash: identity?.requestHash ?? null,
          },
          update: {},
          conflictOn: ['generationJobId'],
        });
        return publication.ownerId === ownerId
          ? { id: publication.id, slug: publication.slug, ownerId }
          : null;
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async findByGenerationJobId(
    generationJobId: string,
  ): Promise<NotificationPublicationTarget | null> {
    const publication = await this.prisma.orm.public.ThreadPublication.where({ generationJobId })
      .select('id', 'ownerId', 'slug')
      .first();
    // A deleted account has no owner left to tell.
    return publication?.ownerId ? { ...publication, ownerId: publication.ownerId } : null;
  }

  async findOwnedGeneration(
    publicationId: string,
    ownerId: string,
  ): Promise<{
    id: string;
    ownerId: string;
    generationJobId: string | null;
    status: PublicationStatus;
  } | null> {
    const publication = await this.prisma.orm.public.ThreadPublication.where({
      id: publicationId,
      ownerId,
    })
      .select('id', 'ownerId', 'generationJobId', 'status')
      .first();
    return publication?.ownerId === ownerId ? { ...publication, ownerId } : null;
  }

  async savePrivateDraft(
    publicationId: string,
    draft: {
      markdown: string;
      citations: Array<{ evidenceId: string; url: string }>;
      judgeScore: number;
      criticScore: number;
      gapsDisclosed?: boolean;
    },
  ): Promise<void> {
    // The flag is stored only when true, so every other article keeps the content it always had.
    const gaps: Record<string, boolean> =
      draft.gapsDisclosed === true ? { gapsDisclosed: true } : {};
    const serializedContent = JSON.stringify({
      markdown: draft.markdown,
      citations: draft.citations,
      ...gaps,
    });
    const safety = evaluatePublicationSafety(
      draft.markdown,
      draft.citations.map(({ url }) => url),
    );
    const reviewReady =
      safety.approved &&
      draft.judgeScore >= MIN_PUBLICATION_JUDGE_SCORE &&
      draft.criticScore >= MIN_PUBLICATION_CRITIC_SCORE;
    await this.prisma.transaction(async (transaction) => {
      const publication = await transaction.orm.public.ThreadPublication.where({
        id: publicationId,
      })
        .select('status')
        .first();
      if (publication?.status !== PublicationStatus.DRAFT) return;
      const title = derivePublicationTitle(draft.markdown);
      await transaction.orm.public.ThreadPublicationRevision.upsert({
        create: {
          publicationId,
          revision: 1,
          title,
          content: { markdown: draft.markdown, citations: draft.citations, ...gaps },
          contentHash: createHash('sha256').update(serializedContent).digest('hex'),
          reviewStatus: reviewReady
            ? RevisionReviewStatus.READY_FOR_REVIEW
            : RevisionReviewStatus.PENDING,
          judgeScore: draft.judgeScore,
          criticScore: draft.criticScore,
          validatedAt: new Date(),
          safetyStatus: safety.approved
            ? PublicationSafetyStatus.APPROVED
            : PublicationSafetyStatus.REVIEW_REQUIRED,
          safetyReasons: safety.reasons,
          indexEligible: reviewReady,
        },
        update: {},
        conflictOn: ['publicationId', 'revision'],
      });
      if (reviewReady) {
        await transaction.orm.public.ThreadPublication.where({
          id: publicationId,
          status: PublicationStatus.DRAFT,
        }).updateAndCount({ status: PublicationStatus.READY_FOR_REVIEW });
      }
    });
  }

  /**
   * Publishes the newest eligible revision. A READY_FOR_REVIEW revision is approved and published;
   * an already approved one is published again after an unpublish (nothing changed, so nothing
   * needs a new review); publishing something already live answers with the live article and
   * `newlyPublished: false`. Two requests landing together cannot both approve: the loser re-reads
   * and gets the idempotent answer.
   */
  async publishReadyRevision(
    publicationId: string,
    ownerId: string,
  ): Promise<PublishOutcome | null> {
    return this.prisma.transaction(async (transaction) => {
      for (let pass = 0; pass < PUBLISH_RACE_PASSES; pass += 1) {
        const owned = await transaction.orm.public.ThreadPublication.where({
          id: publicationId,
          ownerId,
        })
          .select('id', 'slug', 'status', 'publishedAt')
          .include('revisions', (revisions) =>
            revisions
              .where(PUBLISHABLE_REVISION_WHERE)
              .where((revision) => revision.reviewStatus.in(PUBLISHABLE_REVIEW_STATUSES))
              .select('id', 'title', 'content', 'reviewStatus')
              .orderBy((revision) => revision.revision.desc())
              .limit(1),
          )
          .first();
        if (!owned) return null;
        if (owned.status === PublicationStatus.REVOKED) return { kind: 'REVOKED' };
        const revision = owned.revisions[0];
        if (!revision || owned.status === PublicationStatus.DRAFT) return { kind: 'NOT_READY' };
        const content = z.object({ markdown: z.string() }).safeParse(revision.content);
        if (!content.success) return { kind: 'NOT_READY' };
        // A first publish gives the article a readable slug from its title; a republish keeps its link.
        const readableSlug = owned.publishedAt
          ? null
          : derivePublicationSlug(revision.title, owned.id);
        const firstSlug: { slug?: string } = readableSlug ? { slug: readableSlug } : {};
        const view = (publishedAt: Date): PublishedPublication => ({
          id: owned.id,
          slug: readableSlug ?? owned.slug,
          title: resolvePublicationTitle(revision.title, revision.content),
          content: { markdown: content.data.markdown },
          publishedAt,
        });

        if (revision.reviewStatus === RevisionReviewStatus.OWNER_APPROVED) {
          if (owned.status === PublicationStatus.PUBLISHED) {
            return {
              kind: 'PUBLISHED',
              publication: view(owned.publishedAt ?? new Date()),
              newlyPublished: false,
            };
          }
          const publishedAt = new Date();
          const again = await transaction.orm.public.ThreadPublication.where({
            id: publicationId,
            ownerId,
          })
            .where((publication) => publication.status.in(REPUBLISHABLE_STATUSES))
            .updateAndCount({ status: PublicationStatus.PUBLISHED, publishedAt, ...firstSlug });
          if (again === 1) {
            return { kind: 'PUBLISHED', publication: view(publishedAt), newlyPublished: true };
          }
          continue;
        }

        const approved = await transaction.orm.public.ThreadPublicationRevision.where({
          id: revision.id,
          reviewStatus: RevisionReviewStatus.READY_FOR_REVIEW,
        }).updateAndCount({
          reviewStatus: RevisionReviewStatus.OWNER_APPROVED,
          ownerApprovedAt: new Date(),
        });
        // Another request approved it first: read again and answer from what it committed.
        if (approved !== 1) continue;
        const publishedAt = new Date();
        const published = await transaction.orm.public.ThreadPublication.where({
          id: publicationId,
          ownerId,
        })
          .where((publication) => publication.status.in(REPUBLISHABLE_STATUSES))
          .updateAndCount({ status: PublicationStatus.PUBLISHED, publishedAt, ...firstSlug });
        if (published !== 1) {
          await transaction.orm.public.ThreadPublicationRevision.where({
            id: revision.id,
          }).updateAndCount({
            reviewStatus: RevisionReviewStatus.READY_FOR_REVIEW,
            ownerApprovedAt: null,
          });
          return { kind: 'NOT_READY' };
        }
        return { kind: 'PUBLISHED', publication: view(publishedAt), newlyPublished: true };
      }
      return { kind: 'NOT_READY' };
    });
  }

  async createEditedRevision(
    publicationId: string,
    ownerId: string,
    input: EditPublicationRevisionDto,
    safety: PublicationSafetyResult,
  ): Promise<EditedRevisionRecord | null> {
    return this.prisma.transaction(async (transaction) => {
      const priorRequest = await transaction.orm.public.ThreadPublicationRevision.where({
        editIdempotencyKey: input.idempotencyKey,
      })
        .select(
          'id',
          'revision',
          'reviewStatus',
          'safetyStatus',
          'safetyReasons',
          'editRequestHash',
          'revalidationJobId',
        )
        .include('publication', (publication) =>
          publication.select('id', 'ownerId', 'generationJobId'),
        )
        .first();
      if (priorRequest) {
        const { publication: prior } = withRelation(priorRequest, 'publication');
        return prior.id === publicationId && prior.ownerId === ownerId && prior.generationJobId
          ? {
              id: priorRequest.id,
              revision: priorRequest.revision,
              generationJobId: prior.generationJobId,
              revalidationJobId: priorRequest.revalidationJobId,
              reviewStatus: priorRequest.reviewStatus,
              safetyApproved: priorRequest.safetyStatus === PublicationSafetyStatus.APPROVED,
              safetyReasons: z.array(z.string()).catch([]).parse(priorRequest.safetyReasons),
              requestMatches: priorRequest.editRequestHash === this.hashEditRequest(input),
              editInProgress: false,
            }
          : null;
      }

      const publication = await transaction.orm.public.ThreadPublication.where({
        id: publicationId,
        ownerId,
      })
        .where((candidate) =>
          and(
            or(
              candidate.status.in([
                PublicationStatus.READY_FOR_REVIEW,
                PublicationStatus.PUBLISHED,
                PublicationStatus.UNPUBLISHED,
              ]),
              and(candidate.status.eq(PublicationStatus.DRAFT), candidate.revisions.some()),
            ),
            candidate.generationJobId.isNotNull(),
          ),
        )
        .select('id', 'ownerId', 'generationJobId', 'status')
        .first();
      if (!publication?.generationJobId) return null;
      const latest = await transaction.orm.public.ThreadPublicationRevision.where({ publicationId })
        .select('id', 'revision', 'reviewStatus', 'revalidationJobId', 'content')
        .orderBy((revision) => revision.revision.desc())
        .first();
      if (!latest) return null;
      if (
        latest.reviewStatus === RevisionReviewStatus.PENDING &&
        latest.revalidationJobId !== null
      ) {
        return {
          id: latest.id,
          revision: latest.revision,
          generationJobId: publication.generationJobId,
          revalidationJobId: latest.revalidationJobId,
          reviewStatus: latest.reviewStatus,
          safetyApproved: true,
          safetyReasons: [],
          requestMatches: false,
          editInProgress: true,
        };
      }
      // The last approved revision stays publishable until a NEW revision passes the Critic.
      // An edit keeps the disclosure of the article it edits: the notice is never lost by editing.
      const disclosed = latestRevisionContentSchema.safeParse(latest.content);
      const content = {
        markdown: input.markdown,
        citations: input.citations,
        ...(disclosed.success && disclosed.data.gapsDisclosed === true
          ? { gapsDisclosed: true }
          : {}),
      };
      const title = derivePublicationTitle(input.markdown);
      const revision = await transaction.orm.public.ThreadPublicationRevision.select(
        'id',
        'revision',
        'reviewStatus',
        'safetyStatus',
        'safetyReasons',
      ).create({
        publicationId,
        revision: latest.revision + 1,
        title,
        content,
        contentHash: hashPublicationContent(content),
        editIdempotencyKey: input.idempotencyKey,
        editRequestHash: this.hashEditRequest(input),
        reviewStatus: RevisionReviewStatus.PENDING,
        safetyStatus: safety.approved
          ? PublicationSafetyStatus.APPROVED
          : PublicationSafetyStatus.REVIEW_REQUIRED,
        safetyReasons: safety.reasons,
        indexEligible: false,
      });
      return {
        id: revision.id,
        revision: revision.revision,
        generationJobId: publication.generationJobId,
        revalidationJobId: null,
        reviewStatus: revision.reviewStatus,
        safetyApproved: revision.safetyStatus === PublicationSafetyStatus.APPROVED,
        safetyReasons: z.array(z.string()).catch([]).parse(revision.safetyReasons),
        requestMatches: true,
        editInProgress: false,
      };
    });
  }

  /** Undoes an edit whose review was never admitted: the previous approved revision stays current. */
  async discardUnadmittedRevision(
    publicationId: string,
    ownerId: string,
    revisionId: string,
  ): Promise<boolean> {
    const removed = await this.prisma.orm.public.ThreadPublicationRevision.where({
      id: revisionId,
      publicationId,
      reviewStatus: RevisionReviewStatus.PENDING,
      revalidationJobId: null,
    })
      .where((revision) => revision.publication.some({ ownerId }))
      .deleteAndCount();
    return removed === 1;
  }

  /** True when an approved, index-eligible revision exists, which is what Publish needs. */
  /**
   * The newest revision the owner could publish now (reviewed, safe, indexable), with its draft.
   * After a passing edit this is the edit, not the original generated draft.
   */
  async findLatestPublishableRevision(
    publicationId: string,
    ownerId: string,
  ): Promise<LatestRevisionDraft | null> {
    const found = await this.prisma.orm.public.ThreadPublicationRevision.where({
      publicationId,
      safetyStatus: PublicationSafetyStatus.APPROVED,
      indexEligible: true,
    })
      .where((revision) =>
        and(
          revision.publication.some({ ownerId }),
          revision.reviewStatus.in([
            RevisionReviewStatus.READY_FOR_REVIEW,
            RevisionReviewStatus.OWNER_APPROVED,
          ]),
        ),
      )
      .select('content', 'contentHash', 'judgeScore', 'criticScore')
      .orderBy((revision) => revision.revision.desc())
      .first();
    if (!found) return null;
    const content = latestRevisionContentSchema.safeParse(found.content);
    if (!content.success) return null;
    return {
      markdown: content.data.markdown,
      citations: content.data.citations,
      contentHash: found.contentHash,
      judgeScore: found.judgeScore,
      criticScore: found.criticScore,
      ...(content.data.gapsDisclosed === true ? { gapsDisclosed: true } : {}),
    };
  }

  /** The newest stored revision's text and safety verdict, so the owner can be shown what was flagged. */
  async findLatestRevisionSafety(
    publicationId: string,
    ownerId: string,
  ): Promise<{
    blocked: boolean;
    markdown: string;
    citations: Array<{ evidenceId: string; url: string }>;
  } | null> {
    const found = await this.prisma.orm.public.ThreadPublicationRevision.where({ publicationId })
      .where((revision) => revision.publication.some({ ownerId }))
      .select('content', 'safetyStatus')
      .orderBy((revision) => revision.revision.desc())
      .first();
    if (!found) return null;
    const content = latestRevisionContentSchema.safeParse(found.content);
    if (!content.success) return null;
    return {
      blocked: found.safetyStatus !== PublicationSafetyStatus.APPROVED,
      markdown: content.data.markdown,
      citations: content.data.citations,
    };
  }

  async hasPublishableRevision(publicationId: string, ownerId: string): Promise<boolean> {
    const found = await this.prisma.orm.public.ThreadPublicationRevision.where({
      publicationId,
      safetyStatus: PublicationSafetyStatus.APPROVED,
      indexEligible: true,
    })
      .where((revision) =>
        and(
          revision.publication.some({ ownerId }),
          revision.reviewStatus.in([
            RevisionReviewStatus.READY_FOR_REVIEW,
            RevisionReviewStatus.OWNER_APPROVED,
          ]),
        ),
      )
      .select('id')
      .first();
    return found !== null;
  }

  async attachRevalidationJob(
    publicationId: string,
    ownerId: string,
    revisionId: string,
    revalidationJobId: string,
  ): Promise<boolean> {
    const attached = await this.prisma.orm.public.ThreadPublicationRevision.where({
      id: revisionId,
      publicationId,
      reviewStatus: RevisionReviewStatus.PENDING,
      revalidationJobId: null,
    })
      .where((revision) => revision.publication.some({ ownerId }))
      .updateAndCount({ revalidationJobId });
    if (attached === 1) return true;
    const current = await this.prisma.orm.public.ThreadPublicationRevision.where({
      id: revisionId,
      publicationId,
    })
      .where((revision) => revision.publication.some({ ownerId }))
      .select('revalidationJobId')
      .first();
    return current?.revalidationJobId === revalidationJobId;
  }

  /** The newest revision when its paid review has no recorded verdict yet; that one blocks edits. */
  async findPendingRevisionReview(
    publicationId: string,
    ownerId: string,
  ): Promise<{ id: string; contentHash: string } | null> {
    const latest = await this.prisma.orm.public.ThreadPublicationRevision.where({ publicationId })
      .where((revision) => revision.publication.some({ ownerId }))
      .select('id', 'contentHash', 'reviewStatus', 'revalidationJobId')
      .orderBy((revision) => revision.revision.desc())
      .first();
    return latest?.reviewStatus === RevisionReviewStatus.PENDING &&
      latest.revalidationJobId !== null
      ? { id: latest.id, contentHash: latest.contentHash }
      : null;
  }

  async findOwnedRevisionReview(
    publicationId: string,
    revisionId: string,
    ownerId: string,
  ): Promise<OwnedRevisionReviewRecord | null> {
    const revision = await this.prisma.orm.public.ThreadPublicationRevision.where({
      id: revisionId,
      publicationId,
    })
      .where((candidate) => candidate.publication.some({ ownerId }))
      .select('contentHash', 'reviewStatus', 'safetyStatus', 'safetyReasons', 'revalidationJobId')
      .first();
    return revision
      ? {
          ...revision,
          safetyApproved: revision.safetyStatus === PublicationSafetyStatus.APPROVED,
          safetyReasons: z.array(z.string()).catch([]).parse(revision.safetyReasons),
        }
      : null;
  }

  async completeRevisionReview(
    publicationId: string,
    ownerId: string,
    revisionId: string,
    result: {
      contentHash: string;
      ready: boolean;
      judgeScore: number | null;
      criticScore: number | null;
    },
  ): Promise<void> {
    await this.prisma.transaction(async (transaction) => {
      const updated = await transaction.orm.public.ThreadPublicationRevision.where({
        id: revisionId,
        publicationId,
        contentHash: result.contentHash,
        reviewStatus: RevisionReviewStatus.PENDING,
      })
        .where((revision) => revision.publication.some({ ownerId }))
        .updateAndCount({
          reviewStatus: result.ready
            ? RevisionReviewStatus.READY_FOR_REVIEW
            : RevisionReviewStatus.STALE,
          judgeScore: result.judgeScore,
          criticScore: result.criticScore,
          validatedAt: new Date(),
          safetyStatus: PublicationSafetyStatus.APPROVED,
          indexEligible: result.ready,
        });
      if (updated === 1 && result.ready) {
        // The new revision passed: only now do the older unpublished approvals go stale.
        const passed = await transaction.orm.public.ThreadPublicationRevision.where({
          id: revisionId,
        })
          .select('revision')
          .first();
        await transaction.orm.public.ThreadPublicationRevision.where({
          publicationId,
          reviewStatus: RevisionReviewStatus.READY_FOR_REVIEW,
        })
          .where((revision) => revision.revision.lt(passed?.revision ?? 0))
          .updateAndCount({ reviewStatus: RevisionReviewStatus.STALE, indexEligible: false });
        await transaction.orm.public.ThreadPublication.where({ id: publicationId, ownerId })
          .where((publication) =>
            publication.status.in([PublicationStatus.READY_FOR_REVIEW, PublicationStatus.DRAFT]),
          )
          .updateAndCount({ status: PublicationStatus.READY_FOR_REVIEW });
      }
    });
  }

  async findPublic(slug: string): Promise<PublicPublicationRecord | null> {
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
      .select(
        'id',
        'slug',
        'ownerId',
        'contentLocale',
        'publicationType',
        'publishedAt',
        'viewCount',
        'readerCount',
      )
      .include('revisions', (revisions) =>
        revisions
          .where({
            reviewStatus: RevisionReviewStatus.OWNER_APPROVED,
            safetyStatus: PublicationSafetyStatus.APPROVED,
            indexEligible: true,
          })
          .select('revision', 'title', 'content')
          .orderBy((revision) => revision.revision.desc())
          .limit(1),
      )
      .first();
    const revision = publication?.revisions[0];
    const content = z
      .object({
        markdown: z.string(),
        citations: z
          .array(z.object({ url: z.string().url(), evidenceId: z.string().optional() }))
          .default([]),
        gapsDisclosed: z.boolean().optional(),
      })
      .safeParse(revision?.content);
    return publication?.publishedAt && revision && content.success
      ? {
          publicationId: publication.id,
          revision: revision.revision,
          slug: publication.slug,
          title: resolvePublicationTitle(revision.title, revision.content),
          contentLocale: publication.contentLocale as Locale,
          publicationType:
            publication.publicationType as PublicPublicationRecord['publicationType'],
          // Server-side layer of ADR-183: internal source markers become numbers or vanish before
          // any public reader sees the text; only the addresses leave the service.
          content: {
            markdown: resolveCitationMarkers(
              content.data.markdown,
              content.data.citations.map(({ url, evidenceId }) => ({
                url,
                evidenceId: evidenceId ?? '',
              })),
            ),
            citations: content.data.citations.map(({ url }) => ({ url })),
          },
          gapsDisclosed: content.data.gapsDisclosed === true,
          publishedAt: publication.publishedAt,
          viewCount: publication.viewCount,
          readerCount: publication.readerCount,
          ownerId: publication.ownerId,
        }
      : null;
  }

  async countPublicDiscoveries(contentLocale: Locale | null): Promise<number> {
    return this.publicIndex(contentLocale)
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async findPublicDiscoveries(
    contentLocale: Locale,
    cursor: { slug: string; publishedAt: Date } | null,
    take: number,
  ): Promise<PublicPublicationDiscoveryItem[]> {
    const rows = await this.publicIndex(contentLocale)
      .with((query) =>
        cursor
          ? query.where((publication) =>
              or(
                publication.publishedAt.lt(cursor.publishedAt),
                and(
                  publication.publishedAt.eq(cursor.publishedAt),
                  publication.slug.lt(cursor.slug),
                ),
              ),
            )
          : query,
      )
      .select('slug', 'contentLocale', 'publicationType', 'publishedAt')
      .include('revisions', (revisions) =>
        revisions
          .where(PUBLIC_REVISION_WHERE)
          .select('title', 'content')
          .orderBy((revision) => revision.revision.desc())
          .limit(1),
      )
      .orderBy([
        (publication) => publication.publishedAt.desc(),
        (publication) => publication.slug.desc(),
      ])
      .limit(take)
      .all();

    return rows.flatMap((row) => {
      const revision = row.revisions[0];
      const content = z.object({ markdown: z.string() }).safeParse(revision?.content);
      if (!revision || !row.publishedAt || !content.success) return [];
      return [
        {
          slug: row.slug,
          title: resolvePublicationTitle(revision.title, revision.content),
          excerpt: publicationExcerpt(content.data.markdown),
          contentLocale: row.contentLocale as Locale,
          publicationType: row.publicationType as PublicPublicationRecord['publicationType'],
          publishedAt: row.publishedAt,
        },
      ];
    });
  }

  /** `contentLocale` null lists every content language (the all-threads sitemap family). */
  async findPublicSitemapItems(
    contentLocale: Locale | null,
    skip: number,
    take: number,
  ): Promise<PublicPublicationSitemapItem[]> {
    const rows = await this.publicIndex(contentLocale)
      .select('slug', 'publishedAt')
      .orderBy([
        (publication) => publication.publishedAt.desc(),
        (publication) => publication.slug.desc(),
      ])
      .offset(skip)
      .limit(take)
      .all();
    return rows.flatMap((row) =>
      row.publishedAt ? [{ slug: row.slug, publishedAt: row.publishedAt }] : [],
    );
  }

  private publicIndex(contentLocale: Locale | null): PrismaModels['ThreadPublication'] {
    return visiblePublications(this.prisma.orm.public)
      .where((publication) => publication.publishedAt.isNotNull())
      .with((query) => (contentLocale === null ? query : query.where({ contentLocale })));
  }

  async unpublishOwned(publicationId: string, ownerId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.ThreadPublication.where({
      id: publicationId,
      ownerId,
      status: PublicationStatus.PUBLISHED,
    }).updateAndCount({ status: PublicationStatus.UNPUBLISHED, publishedAt: null });
    return result === 1;
  }

  /** Points a still-draft publication at a fresh job; false when it moved on or is not the owner's. */
  async attachRetryJob(
    publicationId: string,
    ownerId: string,
    previousJobId: string,
    newJobId: string,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.ThreadPublication.where({
      id: publicationId,
      ownerId,
      generationJobId: previousJobId,
      status: PublicationStatus.DRAFT,
    }).updateAndCount({
      generationJobId: newJobId,
      generationState: PublicationGenerationState.GENERATING,
      generationFailureCode: null,
      generationFailureStep: null,
      generationFailureRetryable: null,
      generationStateCheckedAt: null,
    });
    return result === 1;
  }

  /** Removes a DRAFT, READY_FOR_REVIEW or UNPUBLISHED publication (never PUBLISHED or REVOKED); revisions and community rows cascade. */
  async deleteOwnedUnpublished(publicationId: string, ownerId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.ThreadPublication.where({
      id: publicationId,
      ownerId,
    })
      .where((publication) => publication.status.in([...OWNER_DELETABLE_PUBLICATION_STATUSES]))
      .deleteAndCount();
    return result === 1;
  }

  async findOwnedExport(publicationId: string, ownerId: string): Promise<PublicationExport | null> {
    const publication = await this.prisma.orm.public.ThreadPublication.where({
      id: publicationId,
      ownerId,
    })
      .include('revisions', (revisions) =>
        revisions
          .select('title', 'content')
          .orderBy((revision) => revision.revision.desc())
          .limit(1),
      )
      .first();
    const revision = publication?.revisions[0];
    const content = z
      .object({
        markdown: z.string(),
        citations: z.array(z.object({ url: z.string().url() })).default([]),
      })
      .safeParse(revision?.content);
    return !revision || !content.success
      ? null
      : {
          title: revision.title,
          markdown: content.data.markdown,
          citations: content.data.citations,
        };
  }

  async setPublicReaction(
    slug: string,
    userId: string,
    input: SetPublicationReactionDto,
  ): Promise<PublicationReactionSummary | null> {
    return this.prisma.transaction(async (transaction) => {
      const publication = await publicPublications(transaction.orm.public, slug)
        .select('id')
        .first();
      if (!publication) return null;
      const value = input.value as PublicationReactionValue;
      await transaction.orm.public.ThreadPublicationReaction.upsert({
        create: { publicationId: publication.id, userId, value },
        update: { value },
        conflictOn: ['publicationId', 'userId'],
      });
      const [likes, dislikes] = await Promise.all([
        transaction.orm.public.ThreadPublicationReaction.where({
          publicationId: publication.id,
          value: PublicationReactionValue.LIKE,
        })
          .aggregate((agg) => ({ total: agg.count() }))
          .then(({ total }) => total),
        transaction.orm.public.ThreadPublicationReaction.where({
          publicationId: publication.id,
          value: PublicationReactionValue.DISLIKE,
        })
          .aggregate((agg) => ({ total: agg.count() }))
          .then(({ total }) => total),
      ]);
      return { likes, dislikes, viewerReaction: input.value };
    });
  }

  async removePublicReaction(
    slug: string,
    userId: string,
  ): Promise<PublicationReactionSummary | null> {
    return this.prisma.transaction(async (transaction) => {
      const publication = await publicPublications(transaction.orm.public, slug)
        .select('id')
        .first();
      if (!publication) return null;
      await transaction.orm.public.ThreadPublicationReaction.where({
        publicationId: publication.id,
        userId,
      }).deleteAndCount();
      const [likes, dislikes] = await Promise.all([
        transaction.orm.public.ThreadPublicationReaction.where({
          publicationId: publication.id,
          value: PublicationReactionValue.LIKE,
        })
          .aggregate((agg) => ({ total: agg.count() }))
          .then(({ total }) => total),
        transaction.orm.public.ThreadPublicationReaction.where({
          publicationId: publication.id,
          value: PublicationReactionValue.DISLIKE,
        })
          .aggregate((agg) => ({ total: agg.count() }))
          .then(({ total }) => total),
      ]);
      return { likes, dislikes, viewerReaction: null };
    });
  }

  async findPublicReactionSummary(
    slug: string,
    viewerId: string | undefined,
  ): Promise<PublicationReactionSummary | null> {
    const publication = await publicPublications(this.prisma.orm.public, slug).select('id').first();
    if (!publication) return null;
    const [likes, dislikes, viewer] = await Promise.all([
      this.prisma.orm.public.ThreadPublicationReaction.where({
        publicationId: publication.id,
        value: PublicationReactionValue.LIKE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.ThreadPublicationReaction.where({
        publicationId: publication.id,
        value: PublicationReactionValue.DISLIKE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      viewerId
        ? this.prisma.orm.public.ThreadPublicationReaction.where({
            publicationId: publication.id,
            userId: viewerId,
          })
            .select('value')
            .first()
        : null,
    ]);
    return { likes, dislikes, viewerReaction: viewer?.value ?? null };
  }

  /**
   * Saves a reader's suggestion under the Thread's row lock, so two suggestions landing together
   * cannot both pass the limits. The owner cannot suggest to themselves.
   */
  async createPublicChangeRequest(
    slug: string,
    requesterId: string,
    input: CreatePublicationChangeRequestDto,
  ): Promise<CreateChangeRequestOutcome> {
    return this.prisma.transaction(async (transaction) => {
      const publication = await publicPublications(transaction.orm.public, slug)
        .select('id', 'ownerId')
        .first();
      if (!publication) return { kind: 'NOT_FOUND' };
      if (publication.ownerId === requesterId) return { kind: 'OWN_THREAD' };
      await transaction.query(
        transaction.raw
          .sql`SELECT id FROM thread_publications WHERE id = ${publication.id} FOR UPDATE`
          .returnsRow({ id: 'pg/text@1' })
          .build(),
      );
      const [byThisPerson, onThisThread] = await Promise.all([
        transaction.orm.public.ThreadPublicationChangeRequest.where({
          publicationId: publication.id,
          requesterId,
          status: 'PENDING',
        })
          .aggregate((agg) => ({ total: agg.count() }))
          .then(({ total }) => total),
        transaction.orm.public.ThreadPublicationChangeRequest.where({
          publicationId: publication.id,
          status: 'PENDING',
        })
          .aggregate((agg) => ({ total: agg.count() }))
          .then(({ total }) => total),
      ]);
      if (byThisPerson >= MAX_PENDING_CHANGE_REQUESTS_PER_USER) return { kind: 'USER_LIMIT' };
      if (onThisThread >= MAX_PENDING_CHANGE_REQUESTS_PER_PUBLICATION) {
        return { kind: 'THREAD_LIMIT' };
      }
      const request = await transaction.orm.public.ThreadPublicationChangeRequest.select(
        'id',
        'suggestion',
        'status',
        'ownerResponse',
        'acceptedRevisionId',
        'createdAt',
      ).create({ publicationId: publication.id, requesterId, suggestion: input.suggestion });
      return { kind: 'CREATED', request };
    });
  }

  async findOwnedChangeRequest(
    publicationId: string,
    ownerId: string,
    requestId: string,
  ): Promise<PublicationChangeRequestView | null> {
    return this.prisma.orm.public.ThreadPublicationChangeRequest.where({
      id: requestId,
      publicationId,
    })
      .where((request) => request.publication.some({ ownerId }))
      .select('id', 'suggestion', 'status', 'ownerResponse', 'acceptedRevisionId', 'createdAt')
      .first();
  }

  async resolveOwnedChangeRequest(
    publicationId: string,
    ownerId: string,
    requestId: string,
    input: ResolvePublicationChangeRequestDto,
    acceptedRevisionId: string | null,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.ThreadPublicationChangeRequest.where({
      id: requestId,
      publicationId,
      status: 'PENDING',
    })
      .where((request) => request.publication.some({ ownerId }))
      .updateAndCount({
        status: input.status,
        ownerResponse: input.ownerResponse ?? null,
        acceptedRevisionId,
      });
    return result === 1;
  }

  async createPublicReport(
    slug: string,
    reporterId: string,
    input: CreatePublicationReportDto,
  ): Promise<{ id: string; status: 'OPEN' } | null> {
    return this.prisma.transaction(async (transaction) => {
      const publication = await publicPublications(transaction.orm.public, slug)
        .select('id')
        .first();
      if (!publication) return null;
      if (input.commentId) {
        const comment = await transaction.orm.public.ThreadPublicationComment.where({
          id: input.commentId,
          publicationId: publication.id,
          status: PublicationCommentStatus.VISIBLE,
        })
          .select('id')
          .first();
        if (!comment) return null;
      }
      const report = await transaction.orm.public.ThreadPublicationReport.select(
        'id',
        'status',
      ).create({
        publicationId: publication.id,
        commentId: input.commentId,
        reporterId,
        reason: input.reason,
        details: input.details,
      });
      return { id: report.id, status: 'OPEN' as const };
    });
  }

  async findOpenModerationReports(limit = 100): Promise<ModerationReportView[]> {
    return this.prisma.orm.public.ThreadPublicationReport.where({
      status: PublicationReportStatus.OPEN,
    })
      .select('id', 'publicationId', 'commentId', 'reason', 'details', 'status', 'createdAt')
      .orderBy((report) => report.createdAt.asc())
      .limit(limit)
      .all();
  }

  async resolveModerationReport(
    reportId: string,
    moderatorId: string,
    status: PublicationReportResolution,
    hideComment: boolean,
  ): Promise<boolean> {
    return this.prisma.transaction(async (transaction) => {
      const report = await transaction.orm.public.ThreadPublicationReport.where({
        id: reportId,
        status: PublicationReportStatus.OPEN,
      })
        .select('id', 'commentId')
        .first();
      if (!report) return false;
      const updated = await transaction.orm.public.ThreadPublicationReport.where({
        id: reportId,
        status: PublicationReportStatus.OPEN,
      }).updateAndCount({
        status:
          status === PublicationReportResolution.RESOLVED
            ? PublicationReportStatus.RESOLVED
            : PublicationReportStatus.DISMISSED,
        moderatedBy: moderatorId,
        moderatedAt: new Date(),
      });
      if (updated !== 1) return false;
      if (hideComment && report.commentId) {
        await transaction.orm.public.ThreadPublicationComment.where({
          id: report.commentId,
          status: PublicationCommentStatus.VISIBLE,
        }).updateAndCount({ status: PublicationCommentStatus.HIDDEN });
      }
      return true;
    });
  }

  private hashEditRequest(input: EditPublicationRevisionDto): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          markdown: input.markdown,
          citations: input.citations.map(({ evidenceId, url }) => ({ evidenceId, url })),
          capMicroUsd: input.capMicroUsd,
          correlationId: input.correlationId,
        }),
      )
      .digest('hex');
  }
}
