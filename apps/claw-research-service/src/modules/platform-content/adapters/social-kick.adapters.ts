import { PLATFORM_CONTENT_ACCEPT_JSON } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import { KICK_CHANNEL, KICK_CLIP, KICK_HOST, KICK_RESERVED } from './social-adapter.constants';
import { asNumber, asRecord, asString, fetchOrBlock, parseJson } from './social-json.util';
import { socialRecord } from './social-record.util';
import { count, withCounts } from './social-text.util';

export function matchKick(url: URL): PlatformContentMatch | null {
  if (bareHost(url) !== KICK_HOST) {
    return null;
  }
  const parts = pathSegments(url);
  const [channel = '', second = '', clip = ''] = parts;
  if (!KICK_CHANNEL.test(channel) || KICK_RESERVED.has(channel.toLowerCase())) {
    return null;
  }
  const slug = channel.toLowerCase();
  const queryClip = url.searchParams.get('clip') ?? '';
  let clipId = parts.length === 1 ? queryClip : '';
  if (parts.length === 3 && second === 'clips') {
    clipId = clip;
  }
  if (clipId.length > 0) {
    return KICK_CLIP.test(clipId)
      ? {
          platform: 'Kick',
          canonicalUrl: `https://${KICK_HOST}/${slug}/clips/${clipId}`,
          kind: PlatformContentKind.VIDEO,
          params: { slug, clip: clipId },
        }
      : null;
  }
  return parts.length === 1
    ? {
        platform: 'Kick',
        canonicalUrl: `https://${KICK_HOST}/${slug}`,
        kind: PlatformContentKind.VIDEO,
        params: { slug },
      }
    : null;
}

function readClip(
  match: PlatformContentMatch,
  root: Record<string, unknown>,
): PlatformContentReadResult {
  const clip = asRecord(root['clip']) ?? root;
  const title = asString(clip['title']);
  if (title === undefined) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Kick returned no public clip for this link.',
    );
  }
  const creator =
    asString(asRecord(clip['creator'])?.['username']) ??
    asString(asRecord(clip['creator'])?.['slug']);
  const category = asString(asRecord(clip['category'])?.['name']);
  return socialRecord(match, {
    title,
    caption: withCounts(category === undefined ? undefined : `Category: ${category}`, [
      count(asNumber(clip['view_count']) ?? asNumber(clip['views']), 'views'),
      count(asNumber(clip['likes_count']) ?? asNumber(clip['likes']), 'likes'),
    ]),
    author: creator,
    publishedAt: toIsoDate(asString(clip['created_at'])),
    thumbnailUrl: asString(clip['thumbnail_url']),
    warnings: [
      'Kick clip data comes from its public clip endpoint; no video file or chat was read',
    ],
  });
}

function readChannel(
  match: PlatformContentMatch,
  root: Record<string, unknown>,
): PlatformContentReadResult {
  const user = asRecord(root['user']);
  const name = asString(user?.['username']) ?? asString(root['slug']);
  if (name === undefined || root['is_banned'] === true) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Kick has no public channel at this link.',
    );
  }
  const live = asRecord(root['livestream']);
  const liveLine =
    live === null
      ? 'Offline when read.'
      : `Live now: ${asString(live['session_title']) ?? 'untitled stream'}.`;
  const bio = asString(user?.['bio']);
  const liveThumb = asString(asRecord(live?.['thumbnail'])?.['url']);
  return socialRecord(match, {
    title: `${name} on Kick`,
    caption: withCounts(bio === undefined ? liveLine : `${bio}\n\n${liveLine}`, [
      count(asNumber(root['followersCount']), 'followers'),
      count(asNumber(live?.['viewer_count']), 'viewers'),
    ]),
    author: name,
    thumbnailUrl: liveThumb ?? asString(user?.['profile_pic']),
    warnings: [],
  });
}

async function readKick(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const clip = match.params['clip'];
  const slug = encodeURIComponent(match.params['slug'] ?? '');
  const endpoint =
    clip === undefined
      ? `https://${KICK_HOST}/api/v1/channels/${slug}`
      : `https://${KICK_HOST}/api/v2/clips/${encodeURIComponent(clip)}`;
  const fetched = await fetchOrBlock(ctx, 'Kick', endpoint, PLATFORM_CONTENT_ACCEPT_JSON);
  if (isBlocked(fetched)) {
    return fetched;
  }
  const root = asRecord(parseJson(fetched.text));
  if (root === null) {
    return blocked(
      PlatformContentBlockedReason.FORBIDDEN,
      'Kick answered with something that is not data.',
    );
  }
  return clip === undefined ? readChannel(match, root) : readClip(match, root);
}

/** Kick: the public channel JSON (the playback URL, which carries a token, is never read) and public clips. */
export const KICK_ADAPTER: PlatformContentAdapter = {
  id: 'social-kick',
  hosts: [KICK_HOST],
  capabilities: { transcript: false, comments: false },
  match: matchKick,
  read: readKick,
};
