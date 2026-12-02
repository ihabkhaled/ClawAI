import { HighlightRenditionStatus, HighlightYoutubeAvailability } from '@claw/shared-types';
import type {
  HighlightCategory,
  HighlightClipView,
  HighlightRenditionView,
  HighlightUpdateClipRequest,
} from '@claw/shared-types';

import {
  HIGHLIGHT_ACTIVE_PUBLICATION_STATUSES,
  HIGHLIGHT_DESCRIPTION_LIMIT_BYTES,
  HIGHLIGHT_TAGS_LIMIT_CHARS,
  HIGHLIGHT_TITLE_LIMIT_CHARS,
} from '@/constants/highlight.constants';
import { HighlightClipSort } from '@/enums/highlight.enum';
import type { HighlightClipCopy, HighlightClipCopyErrors } from '@/types/highlight.types';

/** The stored platform of a job that read a YouTube link. */
const HIGHLIGHT_YOUTUBE_LINK_PLATFORM = 'YOUTUBE';

/**
 * A finished YouTube-link job whose upload is hidden only because no channel is connected: the
 * server offers the upload for it as soon as one is (ADR-258).
 */
export function needsOwnYoutubeChannel(job: {
  platform: string;
  youtubeUpload: HighlightYoutubeAvailability;
}): boolean {
  return (
    job.platform.toUpperCase() === HIGHLIGHT_YOUTUBE_LINK_PLATFORM &&
    job.youtubeUpload === HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE
  );
}

export function countCodePoints(value: string): number {
  return [...value].length;
}

export function countUtf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** The server's text rules, checked next to the field. Each value is a dictionary key or null. */
export function validateHighlightClipCopy(copy: HighlightClipCopy): HighlightClipCopyErrors {
  const hasAngle = (value: string): boolean => value.includes('<') || value.includes('>');
  const check = (value: string, tooLong: boolean, longKey: string): string | null => {
    if (hasAngle(value)) {
      return 'highlights.clips.noAngleBrackets';
    }
    return tooLong ? longKey : null;
  };
  return {
    title:
      copy.title.trim() === ''
        ? 'highlights.clips.titleRequired'
        : check(
            copy.title,
            countCodePoints(copy.title) > HIGHLIGHT_TITLE_LIMIT_CHARS,
            'highlights.clips.titleTooLong',
          ),
    description: check(
      copy.description,
      countUtf8Bytes(copy.description) > HIGHLIGHT_DESCRIPTION_LIMIT_BYTES,
      'highlights.clips.descriptionTooLong',
    ),
    tags: check(
      copy.tags,
      countCodePoints(copy.tags) > HIGHLIGHT_TAGS_LIMIT_CHARS,
      'highlights.clips.tagsTooLong',
    ),
  };
}

export function hasHighlightCopyErrors(errors: HighlightClipCopyErrors): boolean {
  return errors.title !== null || errors.description !== null || errors.tags !== null;
}

/** Only the changed fields, with the version they were read at. */
export function buildHighlightClipUpdate(
  clip: HighlightClipView,
  copy: HighlightClipCopy,
): HighlightUpdateClipRequest {
  return {
    copyVersion: clip.copyVersion,
    ...(copy.title === clip.title ? {} : { title: copy.title }),
    ...(copy.description === clip.description ? {} : { description: copy.description }),
    ...(copy.tags === clip.tags ? {} : { tags: copy.tags }),
  };
}

export function filterAndSortHighlightClips(
  clips: readonly HighlightClipView[],
  sort: HighlightClipSort,
  category: HighlightCategory | null,
): HighlightClipView[] {
  return clips
    .filter((clip) => category === null || clip.category === category)
    .toSorted((first, second) =>
      sort === HighlightClipSort.TIME ? first.startMs - second.startMs : first.rank - second.rank,
    );
}

export function highlightClipCategories(clips: readonly HighlightClipView[]): HighlightCategory[] {
  return [...new Set(clips.map((clip) => clip.category))];
}

export function readyHighlightRenditions(clip: HighlightClipView): HighlightRenditionView[] {
  const latest = new Map<string, HighlightRenditionView>();
  for (const rendition of clip.renditions) {
    const current = latest.get(rendition.aspect);
    if (
      rendition.status === HighlightRenditionStatus.READY &&
      (current === undefined || rendition.renderVersion > current.renderVersion)
    ) {
      latest.set(rendition.aspect, rendition);
    }
  }
  return [...latest.values()];
}

export function hasActiveHighlightPublication(clips: readonly HighlightClipView[]): boolean {
  return clips.some((clip) =>
    clip.publications.some((item) => HIGHLIGHT_ACTIVE_PUBLICATION_STATUSES.has(item.status)),
  );
}

/** Upload is offered only where the server says it applies (a YouTube-link job: only with a channel connected, ADR-258). */
export function canOfferHighlightUpload(availability: HighlightYoutubeAvailability): boolean {
  return availability === HighlightYoutubeAvailability.AVAILABLE;
}
