import {
  HighlightJobStatus,
  HighlightSourceKind,
  LivePlatform,
  type Prisma,
} from '../../../../generated/prisma';
import {
  HIGHLIGHT_JOB_STATUS_SEARCH_WORDS,
  HIGHLIGHT_UPLOAD_SEARCH_WORDS,
} from '../constants/highlight-job-search.constants';

function isTypedIn(words: readonly string[], search: string): boolean {
  const needle = search.toLowerCase();
  return words.some((word) => word.toLowerCase().includes(needle));
}

/** An enum member as a person types it: underscores as spaces. */
function enumWords(member: string): string {
  return member.replaceAll('_', ' ');
}

/**
 * The owner's job list search box: a title substring, a platform name, a status in any of the app's
 * languages, or a word for "uploaded file" (`search` is already trimmed and non-empty by the DTO).
 * An uploaded file stores a placeholder platform, so a platform name only ever matches links.
 * `title` is nullable; `contains` on it matches nothing rather than throwing.
 */
export function highlightJobSearchWhere(search: string): Prisma.HighlightJobWhereInput {
  const platforms = Object.values(LivePlatform).filter((platform) =>
    isTypedIn([enumWords(platform)], search),
  );
  const statuses = Object.values(HighlightJobStatus).filter((status) => {
    const { [status]: translated } = HIGHLIGHT_JOB_STATUS_SEARCH_WORDS;
    return isTypedIn([enumWords(status), ...translated], search);
  });
  return {
    OR: [
      { title: { contains: search, mode: 'insensitive' } },
      { sourceKind: HighlightSourceKind.LINK, platform: { in: platforms } },
      { status: { in: statuses } },
      ...(isTypedIn(HIGHLIGHT_UPLOAD_SEARCH_WORDS, search)
        ? [{ sourceKind: HighlightSourceKind.UPLOAD }]
        : []),
    ],
  };
}
