import { and, type ModelAccessor, or } from '@prisma/orm-postgres/orm-client';

import {
  type Contract,
  HighlightJobStatus,
  HighlightSourceKind,
  LivePlatform,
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
 * `title` is nullable; a match on it finds nothing rather than throwing.
 */
export function highlightJobSearchCondition(search: string) {
  const platforms = Object.values(LivePlatform).filter((platform) =>
    isTypedIn([enumWords(platform)], search),
  );
  const statuses = Object.values(HighlightJobStatus).filter((status) => {
    const { [status]: translated } = HIGHLIGHT_JOB_STATUS_SEARCH_WORDS;
    return isTypedIn([enumWords(status), ...translated], search);
  });
  // What the user typed is text, so the pattern characters in it are escaped.
  const pattern = `%${search.replaceAll(/[\\%_]/g, String.raw`\$&`)}%`;
  return (job: ModelAccessor<Contract, 'HighlightJob'>) =>
    or(
      job.title.ilike(pattern),
      and(job.sourceKind.eq(HighlightSourceKind.LINK), job.platform.in(platforms)),
      job.status.in(statuses),
      ...(isTypedIn(HIGHLIGHT_UPLOAD_SEARCH_WORDS, search)
        ? [job.sourceKind.eq(HighlightSourceKind.UPLOAD)]
        : []),
    );
}
