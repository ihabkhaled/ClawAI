import { HighlightJobStatus, LivePlatform, type Prisma } from '../../../../generated/prisma';

/** Members of `target` whose name, lowercased with underscores turned to spaces, contains `search`. */
function matchingEnumMembers<TValue extends string>(
  target: Readonly<Record<string, TValue>>,
  search: string,
): TValue[] {
  const needle = search.toLowerCase();
  return Object.values(target).filter((member) =>
    member.toLowerCase().replaceAll('_', ' ').includes(needle),
  );
}

/**
 * The owner's job list search box: a title substring, or a platform or status name it was typed
 * as a word of (`search` is already trimmed and non-empty by the DTO). `title` is nullable;
 * `contains` on it matches nothing rather than throwing.
 */
export function highlightJobSearchWhere(search: string): Prisma.HighlightJobWhereInput {
  return {
    OR: [
      { title: { contains: search, mode: 'insensitive' } },
      { platform: { in: matchingEnumMembers(LivePlatform, search) } },
      { status: { in: matchingEnumMembers(HighlightJobStatus, search) } },
    ],
  };
}
