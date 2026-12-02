import {
  HighlightCategory,
  type HighlightClipExplanation,
  HighlightClipStatus,
  type HighlightClipView,
  type HighlightClipVoteView,
  HighlightErrorCode,
  HighlightRenditionAspect,
  HighlightRenditionStatus,
  type HighlightRenditionView,
  Locale,
} from '@claw/shared-types';

import { withoutLinksOrMarkup } from '../../../../common/utilities/plain-text.utility';
import type { HighlightRendition } from '../../../../generated/prisma';
import { highlightVoteAnsweredBySchema } from '../../contracts/schemas/highlight-candidate.schema';
import { highlightStoredExplanationSchema } from '../../contracts/schemas/highlight-clip-explanation.schema';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { HIGHLIGHT_VOTE_COMMENT_MAX_CHARS } from '../constants/highlight-text.constants';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { toHighlightPublicationView } from '../../shared/utilities/highlight-publication-view.utility';
import type { HighlightClipRow } from '../types/highlight-clip-records.types';

function errorCodeOf(value: string | null): HighlightErrorCode | null {
  return value === null ? null : toEnumMember(HighlightErrorCode, value);
}

function categoryOf(value: string | null): HighlightCategory | null {
  return value === null ? null : toEnumMember(HighlightCategory, value);
}

/** Judge comments are model text: cut first, then stripped of links and markup. */
function toVotes(row: HighlightClipRow): HighlightClipVoteView[] {
  return row.candidate.votes.flatMap((vote) => {
    const pick = row.job.models.find((model) => model.position === vote.modelPosition);
    if (pick === undefined) return [];
    // A vote given by a replacement of the pick (ADR-255) names the model that gave it.
    const given = highlightVoteAnsweredBySchema.safeParse(
      typeof vote.details === 'object' && vote.details !== null && 'answeredBy' in vote.details
        ? vote.details.answeredBy
        : undefined,
    );
    const by = given.success ? given.data : pick;
    return [
      {
        position: vote.modelPosition,
        provider: by.provider,
        model: by.model,
        score: vote.score,
        category: categoryOf(vote.category),
        comment:
          vote.comment === null
            ? null
            : withoutLinksOrMarkup(vote.comment.slice(0, HIGHLIGHT_VOTE_COMMENT_MAX_CHARS)),
      },
    ];
  });
}

function toExplanation(row: HighlightClipRow): HighlightClipExplanation | null {
  const stored = highlightStoredExplanationSchema.safeParse(row.explanation);
  return stored.success ? { ...stored.data, votes: toVotes(row) } : null;
}

function toRenditionView(rendition: HighlightRendition): HighlightRenditionView {
  return {
    id: rendition.id,
    aspect:
      toEnumMember(HighlightRenditionAspect, rendition.aspect) ?? HighlightRenditionAspect.PORTRAIT,
    renderVersion: rendition.renderVersion,
    status:
      toEnumMember(HighlightRenditionStatus, rendition.status) ?? HighlightRenditionStatus.FAILED,
    width: rendition.width,
    height: rendition.height,
    sizeBytes: rendition.sizeBytes === null ? null : Number(rendition.sizeBytes),
    durationMs: rendition.durationMs,
    hasThumbnail: rendition.thumbnailAssetId !== null,
    errorCode: errorCodeOf(rendition.errorCode),
  };
}

/** What is left of a clip once its job's download time is over: where it was, nothing it made. */
function withoutResults(view: HighlightClipView): HighlightClipView {
  return {
    ...view,
    status: HighlightClipStatus.EXPIRED,
    title: '',
    description: '',
    tags: '',
    score: null,
    explanation: null,
    renditions: [],
  };
}

export function toHighlightClipView(
  row: HighlightClipRow,
  publications: readonly HighlightPublicationRow[],
  now: Date = new Date(),
): HighlightClipView {
  const score = row.candidate.finalScore;
  const view: HighlightClipView = {
    id: row.id,
    jobId: row.jobId,
    rank: row.rank,
    startMs: row.startMs,
    endMs: row.endMs,
    category: categoryOf(row.category) ?? HighlightCategory.BEST_SCENE,
    status: toEnumMember(HighlightClipStatus, row.status) ?? HighlightClipStatus.FAILED,
    title: row.title,
    description: row.description,
    tags: row.tags,
    language: Object.values(Locale).find((locale) => String(locale) === row.language) ?? Locale.EN,
    copyVersion: row.copyVersion,
    editedByUser: row.editedByUser,
    score: score === null ? null : Math.round(score),
    explanation: toExplanation(row),
    renditions: row.renditions.map(toRenditionView),
    publications: publications
      .filter((publication) => publication.clipId === row.id)
      .map(toHighlightPublicationView),
    expiresAt: row.job.clipsExpireAt?.toISOString() ?? null,
  };
  return isHighlightResultsExpired(row.job, now) ? withoutResults(view) : view;
}
