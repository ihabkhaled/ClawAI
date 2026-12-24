import type {
  HighlightClipView,
  HighlightCreatePublicationRequest,
  HighlightPublicationView,
  HighlightRenditionAspect,
} from '@claw/shared-types';

import {
  HIGHLIGHT_CANCELLABLE_PUBLICATION_STATUSES,
  HIGHLIGHT_RETRYABLE_PUBLICATION_STATUSES,
  HIGHLIGHT_UNSCHEDULED_PUBLICATION_STATUSES,
  HIGHLIGHT_UPLOAD_ALL_SENT_PERCENT,
  HIGHLIGHT_VISIBILITY_EDITABLE_STATUSES,
} from '@/constants/highlight.constants';
import { HighlightDeclarationAnswer } from '@/enums/highlight.enum';
import type { HighlightPublishForm } from '@/types/highlight.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';

/**
 * A video YouTube already received is never sent again, also after ClawAI deleted the saved id, so
 * there is nothing to retry.
 */
export function canRetryHighlightPublication(publication: HighlightPublicationView): boolean {
  return (
    publication.videoId === null &&
    !publication.videoIdRemoved &&
    HIGHLIGHT_RETRYABLE_PUBLICATION_STATUSES.has(publication.status)
  );
}

export function canCancelHighlightPublication(publication: HighlightPublicationView): boolean {
  return (
    publication.progressPercent < HIGHLIGHT_UPLOAD_ALL_SENT_PERCENT &&
    HIGHLIGHT_CANCELLABLE_PUBLICATION_STATUSES.has(publication.status)
  );
}

/** Only an upload made by hand, before it starts: an automatic one keeps the job's choice. */
export function canChangeHighlightVisibility(publication: HighlightPublicationView): boolean {
  return !publication.isAutomatic && HIGHLIGHT_VISIBILITY_EDITABLE_STATUSES.has(publication.status);
}

/** The set time to count down to, or null when this upload has none that still applies. */
export function highlightScheduledTime(publication: HighlightPublicationView): string | null {
  return HIGHLIGHT_UNSCHEDULED_PUBLICATION_STATUSES.has(publication.status)
    ? null
    : publication.publishAt;
}

/** The shapes that have a finished file, for one clip or for every clip of the job. */
export function publishableHighlightAspects(
  clips: readonly HighlightClipView[],
  clipId: string | null,
): HighlightRenditionAspect[] {
  const scope = clipId === null ? clips : clips.filter((clip) => clip.id === clipId);
  return [
    ...new Set(
      scope.flatMap((clip) => readyHighlightRenditions(clip).map((rendition) => rendition.aspect)),
    ),
  ].toSorted((first, second) => second.localeCompare(first));
}

/** Null until the account, the shape and all three declarations are answered. */
export function buildHighlightPublicationRequest(
  form: HighlightPublishForm,
  aspect: HighlightRenditionAspect | null,
): HighlightCreatePublicationRequest | null {
  const { madeForKids, paidPromotion, syntheticMedia } = form;
  if (
    aspect === null ||
    form.accountId === '' ||
    madeForKids === null ||
    paidPromotion === null ||
    syntheticMedia === null
  ) {
    return null;
  }
  return {
    accountId: form.accountId,
    aspect,
    visibility: form.visibility,
    madeForKids: madeForKids === HighlightDeclarationAnswer.YES,
    paidPromotion: paidPromotion === HighlightDeclarationAnswer.YES,
    syntheticMedia: syntheticMedia === HighlightDeclarationAnswer.YES,
    notifySubscribers: form.notifySubscribers,
  };
}
