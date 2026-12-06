import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentBlocked,
  PlatformContentComment,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import { bareHost } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  fetchJson,
  isDigits,
  isoFromUnix,
  makeComment,
  makeMatch,
  notFound,
  num,
  richText,
  str,
} from './forum-shared.adapters';
import { PLATFORM_CONTENT_MAX_COMMENTS } from '../constants/platform-content.constants';

const PLATFORM = 'Hacker News';
const ITEM_API = 'https://hacker-news.firebaseio.com/v0/item';
/** Every request of one read, the story included: a thread is never walked to its end. */
export const HN_MAX_ITEM_REQUESTS = 25;
const BATCH = 6;

function matchHackerNews(url: URL): PlatformContentMatch | null {
  const id = url.searchParams.get('id');
  if (
    bareHost(url) !== 'news.ycombinator.com' ||
    url.pathname !== '/item' ||
    !isDigits(id ?? undefined, 10)
  ) {
    return null;
  }
  return makeMatch(
    PLATFORM,
    PlatformContentKind.THREAD,
    `https://news.ycombinator.com/item?id=${id}`,
    {
      id: id ?? '',
    },
  );
}

type HnItem = Record<string, unknown>;

async function fetchItem(
  ctx: PlatformContentContext,
  id: unknown,
): Promise<HnItem | PlatformContentBlocked | null> {
  const result = await fetchJson(ctx, `${ITEM_API}/${String(id)}.json`);
  return isBlocked(result) ? result : asObject(result.data);
}

function toComment(item: HnItem): PlatformContentComment | null {
  const live = item.type === 'comment' && item.deleted !== true && item.dead !== true;
  return live
    ? makeComment(richText(str(item.text) ?? ''), str(item.by), isoFromUnix(item.time))
    : null;
}

/** Breadth first, in parallel batches, never more than `HN_MAX_ITEM_REQUESTS` requests in all. */
async function walkComments(
  ctx: PlatformContentContext,
  rootKids: readonly unknown[],
  used: { count: number },
  warnings: string[],
): Promise<PlatformContentComment[]> {
  const queue = [...rootKids];
  const comments: PlatformContentComment[] = [];
  while (
    queue.length > 0 &&
    comments.length < PLATFORM_CONTENT_MAX_COMMENTS &&
    used.count < HN_MAX_ITEM_REQUESTS
  ) {
    const size = Math.min(BATCH, HN_MAX_ITEM_REQUESTS - used.count);
    const batch = queue.splice(0, size);
    used.count += batch.length;
    const fetched = await Promise.all(batch.map((id) => fetchItem(ctx, id)));
    for (const item of fetched) {
      if (item !== null && isBlocked(item)) {
        warnings.push('Some comments could not be read.');
        continue;
      }
      const comment = item === null ? null : toComment(item as HnItem);
      if (item !== null && comment !== null && comments.length < PLATFORM_CONTENT_MAX_COMMENTS) {
        comments.push(comment);
        queue.push(...asArray((item as HnItem).kids));
      }
    }
  }
  return comments;
}

async function readHackerNews(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const used = { count: 1 };
  const root = await fetchItem(ctx, match.params.id);
  if (root !== null && isBlocked(root)) {
    return root;
  }
  if (root === null || root.deleted === true || root.dead === true) {
    return notFound(PLATFORM);
  }
  const warnings: string[] = [];
  const comments = await walkComments(ctx, asArray(root.kids), used, warnings);
  const total = num(root.descendants);
  if (total !== undefined && total > comments.length) {
    warnings.push(
      `Showing ${comments.length} of ${total} comments (top ones first, bounded request budget).`,
    );
  }
  const link = str(root.url);
  const text = str(root.text);
  const caption = [
    link === undefined ? '' : `Link: ${link}`,
    text === undefined ? '' : richText(text),
  ]
    .filter((part) => part.length > 0)
    .join('\n');
  return buildRecord(match, {
    title: str(root.title) ?? (root.type === 'comment' ? 'Hacker News comment' : undefined),
    caption: caption.length > 0 ? caption : undefined,
    author: str(root.by),
    publishedAt: isoFromUnix(root.time),
    comments,
    warnings,
  });
}

export const hackerNewsAdapter: PlatformContentAdapter = {
  id: 'forum-hackernews',
  hosts: ['hacker-news.firebaseio.com'],
  capabilities: { transcript: false, comments: true },
  match: matchHackerNews,
  read: readHackerNews,
};
