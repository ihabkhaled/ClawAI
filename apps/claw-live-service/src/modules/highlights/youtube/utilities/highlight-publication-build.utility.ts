import { HighlightErrorCode, HighlightRenditionAspect } from '@claw/shared-types';

import {
  HighlightAspect,
  HighlightClipStatus,
  HighlightPublicationStatus,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { highlightPublishDeclarationsSchema } from '../schemas/highlight-publish-declarations.schema';
import type {
  HighlightAutoPlan,
  HighlightDeclarationAnswers,
  HighlightDeclarations,
  HighlightNewPublication,
  HighlightPublicationBody,
  HighlightPublicationChoice,
  HighlightPublishableClip,
} from '../types/highlight-publication.types';
import { highlightScheduleHash } from './highlight-publish-schedule.utility';
import { isHighlightYoutubeText } from './highlight-youtube-content.utility';

/** All three answers, or null: none of them ever has a default. */
export function highlightDeclarations(
  body: HighlightDeclarationAnswers,
): HighlightDeclarations | null {
  const { madeForKids, paidPromotion, syntheticMedia } = body;
  return typeof madeForKids === 'boolean' &&
    typeof paidPromotion === 'boolean' &&
    typeof syntheticMedia === 'boolean'
    ? { madeForKids, paidPromotion, syntheticMedia }
    : null;
}

/**
 * What a job's auto-upload sends: its stored answers (all three are required) and the shape. A job
 * that renders both shapes uploads only the portrait one. Null when an answer is missing.
 */
export function highlightAutoPlan(
  aspect: HighlightAspect,
  publishDefaults: unknown,
): HighlightAutoPlan | null {
  const parsed = highlightPublishDeclarationsSchema.safeParse(publishDefaults);
  if (!parsed.success) return null;
  const declarations = highlightDeclarations(parsed.data);
  if (declarations === null) return null;
  return {
    ...declarations,
    notifySubscribers: parsed.data.notifySubscribers ?? false,
    aspect:
      aspect === HighlightAspect.LANDSCAPE
        ? HighlightRenditionAspect.LANDSCAPE
        : HighlightRenditionAspect.PORTRAIT,
  };
}

/** The newest finished file of this shape, or null. Renditions arrive newest first. */
export function highlightPublishableRendition(
  clip: HighlightPublishableClip,
  aspect: HighlightRenditionAspect,
): HighlightPublishableClip['renditions'][number] | null {
  const finished = clip.status === HighlightClipStatus.READY ? clip.renditions : [];
  return (
    finished.find(
      (rendition) =>
        String(rendition.aspect) === String(aspect) &&
        rendition.status === HighlightRenditionStatus.READY &&
        rendition.videoAssetId !== null,
    ) ?? null
  );
}

/**
 * Whether a stored upload answers this request (a replayed Idempotency-Key). The visibility is
 * left out: it may be changed before the upload starts, and YouTube may force it to private.
 */
export function isHighlightSameRequest(
  row: HighlightPublicationRow,
  body: HighlightPublicationBody,
): boolean {
  return (
    row.accountId === body.accountId &&
    String(row.rendition.aspect) === String(body.aspect) &&
    row.madeForKids === body.madeForKids &&
    row.paidPromotion === body.paidPromotion &&
    row.syntheticMedia === body.syntheticMedia &&
    row.notifySubscribers === (body.notifySubscribers ?? false) &&
    (row.scheduleHash ?? null) === highlightScheduleHash(body.schedule)
  );
}

/** "renditionId:accountId": the database allows one live upload of a file to a channel. */
export function highlightActiveKey(renditionId: string, accountId: string): string {
  return `${renditionId}:${accountId}`;
}

/**
 * The new upload with the clip's text frozen as it is. Text YouTube would refuse is stored as a
 * FAILED row the user can see, edit the clip for, and retry.
 */
export function toHighlightNewPublication(
  choice: HighlightPublicationChoice,
  clip: HighlightPublishableClip,
  renditionId: string,
  now: Date,
): HighlightNewPublication {
  const sendable = isHighlightYoutubeText(clip);
  return {
    jobId: clip.jobId,
    clipId: clip.id,
    renditionId,
    accountId: choice.accountId,
    userId: choice.userId,
    status: sendable ? HighlightPublicationStatus.QUEUED : HighlightPublicationStatus.FAILED,
    errorCode: sendable ? null : HighlightErrorCode.HIGHLIGHT_CLIP_TEXT_INVALID,
    activeKey: sendable ? highlightActiveKey(renditionId, choice.accountId) : null,
    finishedEventPendingAt: sendable ? null : now,
    idempotencyKey: choice.idempotencyKey,
    title: clip.title,
    description: clip.description,
    tags: clip.tags,
    language: clip.language,
    visibility: choice.visibility,
    madeForKids: choice.madeForKids,
    paidPromotion: choice.paidPromotion,
    syntheticMedia: choice.syntheticMedia,
    notifySubscribers: choice.notifySubscribers,
  };
}
