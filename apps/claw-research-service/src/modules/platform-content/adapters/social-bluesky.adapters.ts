import {
  PLATFORM_CONTENT_ACCEPT_JSON,
  PLATFORM_CONTENT_MAX_COMMENTS,
} from '../constants/platform-content.constants';
import { BLUESKY_VIDEO_HOST } from '../constants/platform-transcript.constants';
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
import { addTranscript } from '../utilities/transcript.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  BLUESKY_ACTOR,
  BLUESKY_API_HOST,
  BLUESKY_HOST,
  BLUESKY_REPLY_DEPTH,
  BLUESKY_RKEY,
  SOCIAL_WARNING_NO_ALT,
} from './social-adapter.constants';
import type { SocialBlueskyEmbedParts } from './social-adapter.types';
import { blueskyCaptionTracks } from './social-bluesky-captions.util';
import { asArray, asNumber, asRecord, asString, fetchOrBlock, parseJson } from './social-json.util';
import { socialRecord } from './social-record.util';
import { count, withCounts } from './social-text.util';

function collectEmbed(embedValue: unknown): SocialBlueskyEmbedParts {
  const parts: SocialBlueskyEmbedParts = { alts: [], unlabelled: 0 };
  const embed = asRecord(embedValue);
  if (embed === null) {
    return parts;
  }
  const media = asRecord(embed['media']) ?? embed;
  const playlist = asString(media['playlist']);
  if (playlist !== undefined) {
    parts.playlist = playlist;
  }
  for (const image of asArray(media['images'])) {
    const item = asRecord(image);
    const alt = asString(item?.['alt']);
    if (alt === undefined) {
      parts.unlabelled += 1;
    } else {
      parts.alts.push(alt);
    }
    parts.thumb ??= asString(item?.['thumb']);
  }
  const videoAlt = asString(media['alt']);
  if (videoAlt !== undefined) {
    parts.alts.push(videoAlt);
    parts.thumb ??= asString(media['thumbnail']);
  }
  const external = asRecord(media['external']) ?? asRecord(embed['external']);
  const uri = asString(external?.['uri']);
  if (uri !== undefined) {
    const label = asString(external?.['title']) ?? uri;
    parts.link = `${label} (${uri})`;
    parts.thumb ??= asString(external?.['thumb']);
  }
  return parts;
}

function authorOf(post: Record<string, unknown>): string | undefined {
  const author = asRecord(post['author']);
  const handle = asString(author?.['handle']);
  const name = asString(author?.['displayName']);
  return name !== undefined && handle !== undefined
    ? `${name} (@${handle})`
    : (name ?? (handle === undefined ? undefined : `@${handle}`));
}

function textOf(post: Record<string, unknown>): string | undefined {
  return asString(asRecord(post['record'])?.['text']);
}

function replyOf(node: unknown): PlatformContentComment | null {
  const post = asRecord(asRecord(node)?.['post']);
  const text = post === null ? undefined : textOf(post);
  if (post === null || text === undefined) {
    return null;
  }
  const author = authorOf(post);
  const publishedAt = toIsoDate(asString(asRecord(post['record'])?.['createdAt']));
  return {
    text,
    ...(author === undefined ? {} : { author }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
  };
}

export function matchBluesky(url: URL): PlatformContentMatch | null {
  if (bareHost(url) !== BLUESKY_HOST) {
    return null;
  }
  const [profile, actor = '', post, rkey = '', ...rest] = pathSegments(url);
  if (
    profile !== 'profile' ||
    post !== 'post' ||
    rest.length > 0 ||
    !BLUESKY_ACTOR.test(actor) ||
    !BLUESKY_RKEY.test(rkey)
  ) {
    return null;
  }
  const normalized = actor.startsWith('did:') ? actor : actor.toLowerCase();
  return {
    platform: 'Bluesky',
    canonicalUrl: `https://${BLUESKY_HOST}/profile/${normalized}/post/${rkey}`,
    kind: PlatformContentKind.POST,
    params: { actor: normalized, rkey },
  };
}

async function readBluesky(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const uri = `at://${match.params['actor'] ?? ''}/app.bsky.feed.post/${match.params['rkey'] ?? ''}`;
  const endpoint =
    `https://${BLUESKY_API_HOST}/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(uri)}` +
    `&depth=${BLUESKY_REPLY_DEPTH}&parentHeight=0`;
  const fetched = await fetchOrBlock(ctx, 'Bluesky', endpoint, PLATFORM_CONTENT_ACCEPT_JSON);
  if (isBlocked(fetched)) {
    return fetched;
  }
  const thread = asRecord(asRecord(parseJson(fetched.text))?.['thread']);
  const post = asRecord(thread?.['post']);
  if (
    thread === null ||
    post === null ||
    (textOf(post) === undefined && asRecord(post['embed']) === null)
  ) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Bluesky has no public post at this link (deleted, blocked or private).',
    );
  }
  const embed = collectEmbed(post['embed']);
  const comments: PlatformContentComment[] = [];
  for (const node of asArray(thread['replies'])) {
    const reply = replyOf(node);
    if (reply !== null) {
      comments.push(reply);
    }
    if (comments.length >= PLATFORM_CONTENT_MAX_COMMENTS) {
      break;
    }
  }
  const warnings: string[] = [];
  if (embed.unlabelled > 0) {
    warnings.push(SOCIAL_WARNING_NO_ALT);
  }
  const text = textOf(post);
  const caption = embed.link === undefined ? text : `${text ?? ''}\n\nLink: ${embed.link}`.trim();
  const record = socialRecord(match, {
    caption: withCounts(caption, [
      count(asNumber(post['likeCount']), 'likes'),
      count(asNumber(post['repostCount']), 'reposts'),
      count(asNumber(post['replyCount']), 'replies'),
    ]),
    author: authorOf(post),
    publishedAt: toIsoDate(asString(asRecord(post['record'])?.['createdAt'])),
    thumbnailUrl: embed.thumb,
    imageNotes: embed.alts,
    comments,
    warnings,
  });
  const { playlist } = embed;
  return playlist === undefined
    ? record
    : addTranscript(ctx, record, () => blueskyCaptionTracks(ctx, playlist));
}

/**
 * Bluesky: public AppView `getPostThread`, no key, no login; replies one level deep. A video post with captions
 * also gives its transcript.
 */
export const BLUESKY_ADAPTER: PlatformContentAdapter = {
  id: 'social-bluesky',
  hosts: [BLUESKY_API_HOST, BLUESKY_VIDEO_HOST],
  capabilities: { transcript: true, comments: true },
  match: matchBluesky,
  read: readBluesky,
};
