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
import { pathSegments } from '../utilities/url.utility';
import {
  LEMMY_COMMENTS_PATH,
  LEMMY_HOSTS,
  LEMMY_POST_ID,
  LEMMY_POST_PATH,
  LEMMY_WARNING_NSFW,
} from './social-lemmy.constants';
import { asArray, asNumber, asRecord, asString, fetchOrBlock, parseJson } from './social-json.util';
import { socialRecord } from './social-record.util';
import { count, fragmentToText as fragmentOf, withCounts } from './social-text.util';

/** Longest piece of one field read as markup: the text scan is linear per `<`, so the input is bounded first. */
const LEMMY_MAX_FIELD_CHARS = 20_000;

/** One field as plain text: markup gone, entities decoded once, input bounded. */
function fragmentToText(html: string): string {
  return fragmentOf(html, LEMMY_MAX_FIELD_CHARS);
}

export function matchLemmy(url: URL): PlatformContentMatch | null {
  // The exact instance host, not `bareHost`: that drops `www.` and `m.`, and an instance is named exactly.
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    !LEMMY_HOSTS.includes(host)
  ) {
    return null;
  }
  const [kind = '', id = '', ...rest] = pathSegments(url);
  if (kind !== 'post' || rest.length > 0 || !LEMMY_POST_ID.test(id)) {
    return null;
  }
  return {
    platform: 'Lemmy',
    canonicalUrl: `https://${host}/post/${id}`,
    kind: PlatformContentKind.POST,
    params: { host, id },
  };
}

function commentsOf(body: string): PlatformContentComment[] {
  const comments: PlatformContentComment[] = [];
  for (const node of asArray(asRecord(parseJson(body))?.['comments'])) {
    const view = asRecord(node);
    const comment = asRecord(view?.['comment']);
    const text = fragmentToText(asString(comment?.['content']) ?? '');
    if (comment === null || comment['removed'] === true || comment['deleted'] === true) {
      continue;
    }
    if (text.length > 0) {
      const author = fragmentToText(
        asString(asRecord(view?.['creator'])?.['name']) ?? '',
      ).replaceAll('\n', ' ');
      const publishedAt = toIsoDate(asString(comment['published']));
      comments.push({
        text,
        ...(author.length === 0 ? {} : { author }),
        ...(publishedAt === undefined ? {} : { publishedAt }),
      });
    }
    if (comments.length >= PLATFORM_CONTENT_MAX_COMMENTS) {
      break;
    }
  }
  return comments;
}

async function readLemmy(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const host = match.params['host'] ?? '';
  const id = match.params['id'] ?? '';
  const fetched = await fetchOrBlock(
    ctx,
    'Lemmy',
    `https://${host}${LEMMY_POST_PATH}?id=${id}`,
    PLATFORM_CONTENT_ACCEPT_JSON,
  );
  if (isBlocked(fetched)) {
    return fetched;
  }
  const view = asRecord(asRecord(parseJson(fetched.text))?.['post_view']);
  const post = asRecord(view?.['post']);
  const title = fragmentToText(asString(post?.['name']) ?? '').replaceAll('\n', ' ');
  if (
    view === null ||
    post === null ||
    title.length === 0 ||
    post['removed'] === true ||
    post['deleted'] === true
  ) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Lemmy returned no public post for this link.',
    );
  }
  const warnings: string[] = [];
  let comments: PlatformContentComment[] = [];
  const replies = await fetchOrBlock(
    ctx,
    'Lemmy',
    `https://${host}${LEMMY_COMMENTS_PATH}?post_id=${id}&sort=Top&max_depth=1&limit=${String(PLATFORM_CONTENT_MAX_COMMENTS)}`,
    PLATFORM_CONTENT_ACCEPT_JSON,
  );
  if (isBlocked(replies)) {
    warnings.push('comments could not be read from this server');
  } else {
    comments = commentsOf(replies.text);
  }
  if (post['nsfw'] === true) {
    warnings.push(LEMMY_WARNING_NSFW);
  }
  const creator = asRecord(view['creator']);
  const community = fragmentToText(
    asString(asRecord(view['community'])?.['name']) ?? '',
  ).replaceAll('\n', ' ');
  const author = fragmentToText(
    asString(creator?.['display_name']) ?? asString(creator?.['name']) ?? '',
  ).replaceAll('\n', ' ');
  const counts = asRecord(view['counts']);
  const link = asString(post['url']);
  const body = fragmentToText(asString(post['body']) ?? '');
  const caption = [
    community.length === 0 ? undefined : `[Community: c/${community}]`,
    link === undefined ? undefined : `[Link: ${link}]`,
    body.length === 0 ? undefined : body,
  ]
    .filter((part): part is string => part !== undefined)
    .join('\n');
  const thumbnail = asString(post['thumbnail_url']);
  return socialRecord(match, {
    title,
    caption: withCounts(caption, [
      count(asNumber(counts?.['score']), 'points'),
      count(asNumber(counts?.['comments']), 'comments'),
    ]),
    author: author.length === 0 ? undefined : author,
    publishedAt: toIsoDate(asString(post['published'])),
    thumbnailUrl: thumbnail,
    comments,
    warnings,
  });
}

/** Lemmy: the documented public REST API of seven named instances; a post and its top comments, no token. */
export const LEMMY_ADAPTER: PlatformContentAdapter = {
  id: 'social-lemmy',
  hosts: LEMMY_HOSTS,
  capabilities: { transcript: false, comments: true },
  match: matchLemmy,
  read: readLemmy,
};
