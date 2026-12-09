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
  MASTODON_ACCOUNT,
  MASTODON_HOSTS,
  MASTODON_ID,
  MASTODON_USER,
  SOCIAL_WARNING_NO_ALT,
} from './social-adapter.constants';
import type { SocialMastodonStatusParts } from './social-adapter.types';
import { asArray, asNumber, asRecord, asString, fetchOrBlock, parseJson } from './social-json.util';
import { socialRecord } from './social-record.util';
import { count, fragmentToText, withCounts } from './social-text.util';

function accountOf(status: Record<string, unknown>): string | undefined {
  const account = asRecord(status['account']);
  const name = asString(account?.['display_name']);
  const acct = asString(account?.['acct']);
  return name !== undefined && acct !== undefined
    ? `${name} (@${acct})`
    : (name ?? (acct === undefined ? undefined : `@${acct}`));
}

function partsOf(status: Record<string, unknown>): SocialMastodonStatusParts {
  const spoiler = asString(status['spoiler_text']);
  const body = fragmentToText(asString(status['content']) ?? '');
  const account = accountOf(status);
  const publishedAt = toIsoDate(asString(status['created_at']));
  return {
    text: spoiler === undefined ? body : `[Content warning: ${spoiler}]\n${body}`.trim(),
    ...(account === undefined ? {} : { account }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
  };
}

export function matchMastodon(url: URL): PlatformContentMatch | null {
  const host = bareHost(url);
  if (!MASTODON_HOSTS.includes(host)) {
    return null;
  }
  const parts = pathSegments(url);
  const [first = '', second = '', third = '', fourth = ''] = parts;
  const byHandle = MASTODON_ACCOUNT.test(first) && parts.length === 2;
  const byUsers =
    first === 'users' && MASTODON_USER.test(second) && third === 'statuses' && parts.length === 4;
  let id = byUsers ? fourth : '';
  if (byHandle) {
    id = second;
  }
  if (!(byHandle || byUsers) || !MASTODON_ID.test(id)) {
    return null;
  }
  const handle = byHandle ? first : `@${second}`;
  return {
    platform: 'Mastodon',
    canonicalUrl: `https://${host}/${handle}/${id}`,
    kind: PlatformContentKind.POST,
    params: { host, id },
  };
}

async function readMastodon(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const host = match.params['host'] ?? '';
  const id = match.params['id'] ?? '';
  const base = `https://${host}/api/v1/statuses/${id}`;
  const fetched = await fetchOrBlock(ctx, 'Mastodon', base, PLATFORM_CONTENT_ACCEPT_JSON);
  if (isBlocked(fetched)) {
    return fetched;
  }
  const status = asRecord(parseJson(fetched.text));
  if (
    status === null ||
    (asString(status['content']) === undefined && asArray(status['media_attachments']).length === 0)
  ) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Mastodon returned no public status for this link.',
    );
  }
  const warnings: string[] = [];
  const comments: PlatformContentComment[] = [];
  const context = await fetchOrBlock(
    ctx,
    'Mastodon',
    `${base}/context`,
    PLATFORM_CONTENT_ACCEPT_JSON,
  );
  if (isBlocked(context)) {
    warnings.push('replies could not be read from this server');
  } else {
    for (const node of asArray(asRecord(parseJson(context.text))?.['descendants'])) {
      const reply = asRecord(node);
      const parts = reply === null ? null : partsOf(reply);
      if (parts !== null && parts.text.length > 0) {
        comments.push({
          text: parts.text,
          ...(parts.account === undefined ? {} : { author: parts.account }),
          ...(parts.publishedAt === undefined ? {} : { publishedAt: parts.publishedAt }),
        });
      }
      if (comments.length >= PLATFORM_CONTENT_MAX_COMMENTS) {
        break;
      }
    }
  }
  const media = asArray(status['media_attachments']).map((item) => asRecord(item));
  const alts = media
    .map((item) => asString(item?.['description']))
    .filter((alt): alt is string => alt !== undefined);
  if (media.length > alts.length) {
    warnings.push(SOCIAL_WARNING_NO_ALT);
  }
  const main = partsOf(status);
  return socialRecord(match, {
    caption: withCounts(main.text, [
      count(asNumber(status['favourites_count']), 'favourites'),
      count(asNumber(status['reblogs_count']), 'boosts'),
      count(asNumber(status['replies_count']), 'replies'),
    ]),
    author: main.account,
    publishedAt: main.publishedAt,
    thumbnailUrl: asString(asRecord(media[0])?.['preview_url']),
    imageNotes: alts,
    comments,
    warnings,
  });
}

/** Mastodon: the documented public REST API of six named instances; a status and its replies, no token. */
export const MASTODON_ADAPTER: PlatformContentAdapter = {
  id: 'social-mastodon',
  hosts: MASTODON_HOSTS,
  capabilities: { transcript: false, comments: true },
  match: matchMastodon,
  read: readMastodon,
};
