import {
  PLATFORM_CONTENT_ACCEPT_JSON,
  PLATFORM_CONTENT_MAX_COMMENTS,
} from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentComment,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  REDDIT_FETCH_HOST,
  REDDIT_HOSTS,
  REDDIT_ID,
  REDDIT_REMOVED_BODIES,
  REDDIT_SHORT_HOST,
  REDDIT_SUBREDDIT,
} from './social-adapter.constants';
import { asArray, asNumber, asRecord, asString, fetchOrBlock, parseJson } from './social-json.util';
import { socialRecord } from './social-record.util';
import { count, withCounts } from './social-text.util';

function postId(url: URL): { id: string; subreddit?: string } | null {
  const host = bareHost(url);
  const parts = pathSegments(url);
  if (host === REDDIT_SHORT_HOST) {
    return parts.length === 1 && REDDIT_ID.test(parts[0] ?? '')
      ? { id: (parts[0] ?? '').toLowerCase() }
      : null;
  }
  if (!REDDIT_HOSTS.includes(host)) {
    return null;
  }
  const [first, second = '', third, fourth = ''] = parts;
  if (
    first === 'r' &&
    REDDIT_SUBREDDIT.test(second) &&
    third === 'comments' &&
    REDDIT_ID.test(fourth)
  ) {
    return { id: fourth.toLowerCase(), subreddit: second };
  }
  if (first === 'comments' && REDDIT_ID.test(second)) {
    return { id: second.toLowerCase() };
  }
  return null;
}

export function matchReddit(url: URL): PlatformContentMatch | null {
  const found = postId(url);
  if (found === null) {
    return null;
  }
  return {
    platform: 'Reddit',
    canonicalUrl: `https://www.reddit.com/${found.subreddit === undefined ? '' : `r/${found.subreddit}/`}comments/${found.id}/`,
    kind: PlatformContentKind.POST,
    params: {
      id: found.id,
      ...(found.subreddit === undefined ? {} : { subreddit: found.subreddit }),
    },
  };
}

function listingChildren(listing: unknown): Record<string, unknown>[] {
  const children = asArray(asRecord(asRecord(listing)?.['data'])?.['children']);
  return children
    .map((child) => asRecord(child))
    .filter((child): child is Record<string, unknown> => child !== null);
}

function commentsOf(listing: unknown): PlatformContentComment[] {
  const comments: PlatformContentComment[] = [];
  for (const child of listingChildren(listing)) {
    const data = asRecord(child['data']);
    const body = asString(data?.['body']);
    if (
      child['kind'] !== 't1' ||
      data === null ||
      body === undefined ||
      REDDIT_REMOVED_BODIES.has(body.trim())
    ) {
      continue;
    }
    const author = asString(data['author']);
    const created = asNumber(data['created_utc']);
    const publishedAt =
      created === undefined ? undefined : toIsoDate(new Date(created * 1000).toISOString());
    comments.push({
      text: body,
      ...(author === undefined ? {} : { author: `u/${author}` }),
      ...(publishedAt === undefined ? {} : { publishedAt }),
    });
    if (comments.length >= PLATFORM_CONTENT_MAX_COMMENTS) {
      break;
    }
  }
  return comments;
}

function refusalFromBody(text: string): PlatformContentReadResult | null {
  if (text.trimStart().startsWith('<')) {
    return blocked(
      PlatformContentBlockedReason.FORBIDDEN,
      'Reddit answered with a block page instead of data.',
    );
  }
  const json = asRecord(parseJson(text));
  const status = asNumber(json?.['error']);
  if (status === 429) {
    return blocked(
      PlatformContentBlockedReason.RATE_LIMITED,
      'Reddit is rate limiting public requests.',
    );
  }
  if (status === 404) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Reddit has no public post at this link.',
    );
  }
  return status === undefined
    ? null
    : blocked(PlatformContentBlockedReason.FORBIDDEN, 'Reddit refused the public request.');
}

async function readReddit(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const id = match.params['id'] ?? '';
  const sub = match.params['subreddit'];
  const path = `${sub === undefined ? '' : `/r/${sub}`}/comments/${id}.json`;
  const url = `https://${REDDIT_FETCH_HOST}${path}?limit=${PLATFORM_CONTENT_MAX_COMMENTS}&sort=top&raw_json=1`;
  const fetched = await fetchOrBlock(ctx, 'Reddit', url, PLATFORM_CONTENT_ACCEPT_JSON);
  if (isBlocked(fetched)) {
    return fetched;
  }
  const refusal = refusalFromBody(fetched.text);
  if (refusal !== null) {
    return refusal;
  }
  const listings = asArray(parseJson(fetched.text));
  const post = asRecord(asRecord(listingChildren(listings[0])[0]?.['data']));
  if (post === null || asString(post['title']) === undefined) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Reddit returned no public post for this link.',
    );
  }
  const body = asString(post['selftext']);
  const link = asString(post['url_overridden_by_dest']);
  const author = asString(post['author']);
  const created = asNumber(post['created_utc']);
  const thumb = asString(post['thumbnail']);
  const warnings: string[] = [];
  if (post['over_18'] === true) {
    warnings.push('the post is marked 18+');
  }
  return socialRecord(match, {
    title: asString(post['title']),
    caption: withCounts(body ?? (link === undefined ? undefined : `Link: ${link}`), [
      count(asNumber(post['score']), 'points'),
      count(asNumber(post['num_comments']), 'comments'),
    ]),
    author: author === undefined ? undefined : `u/${author}`,
    publishedAt:
      created === undefined ? undefined : toIsoDate(new Date(created * 1000).toISOString()),
    thumbnailUrl: thumb?.startsWith('https://') === true ? thumb : undefined,
    comments: commentsOf(listings[1]),
    warnings,
  });
}

/**
 * Reddit: the public `.json` of a post. The platform often answers 403 or a block page to automated reads;
 * that comes back as a blocked outcome and is never worked around (the service then tries an archive or snippet).
 */
export const REDDIT_ADAPTER: PlatformContentAdapter = {
  id: 'social-reddit',
  hosts: [REDDIT_FETCH_HOST],
  capabilities: { transcript: false, comments: true },
  match: matchReddit,
  read: readReddit,
};
