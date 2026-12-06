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
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  BILIBILI_API_HOST,
  BILIBILI_BLOCK_CODES,
  BILIBILI_BVID,
  BILIBILI_MISSING_CODES,
} from './social-adapter.constants';
import { asArray, asNumber, asRecord, asString, fetchOrBlock, parseJson } from './social-json.util';
import { socialRecord } from './social-record.util';
import { count, withCounts } from './social-text.util';

export function matchBilibili(url: URL): PlatformContentMatch | null {
  if (bareHost(url) !== 'bilibili.com') {
    return null;
  }
  const [video = '', bvid = '', ...rest] = pathSegments(url);
  if (video !== 'video' || rest.length > 0 || !BILIBILI_BVID.test(bvid)) {
    return null;
  }
  return {
    platform: 'Bilibili',
    canonicalUrl: `https://www.bilibili.com/video/${bvid}/`,
    kind: PlatformContentKind.VIDEO,
    params: { bvid },
  };
}

function refusalFor(code: number): PlatformContentReadResult | null {
  if (code === 0) {
    return null;
  }
  if (BILIBILI_MISSING_CODES.has(code)) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Bilibili has no public video at this link.',
    );
  }
  if (BILIBILI_BLOCK_CODES.has(code)) {
    return blocked(PlatformContentBlockedReason.FORBIDDEN, 'Bilibili refused the public request.');
  }
  return blocked(PlatformContentBlockedReason.UNAVAILABLE, 'Bilibili did not return the video.');
}

async function readComments(
  ctx: PlatformContentContext,
  aid: number,
): Promise<PlatformContentComment[] | null> {
  const endpoint = `https://${BILIBILI_API_HOST}/x/v2/reply/main?type=1&oid=${aid}&mode=3&ps=${PLATFORM_CONTENT_MAX_COMMENTS}`;
  const fetched = await fetchOrBlock(ctx, 'Bilibili', endpoint, PLATFORM_CONTENT_ACCEPT_JSON);
  if (isBlocked(fetched)) {
    return null;
  }
  const root = asRecord(parseJson(fetched.text));
  if (root === null || asNumber(root['code']) !== 0) {
    return null;
  }
  const comments: PlatformContentComment[] = [];
  for (const node of asArray(asRecord(root['data'])?.['replies'])) {
    const reply = asRecord(node);
    const text = asString(asRecord(reply?.['content'])?.['message']);
    const author = asString(asRecord(reply?.['member'])?.['uname']);
    const ctime = asNumber(reply?.['ctime']);
    if (text !== undefined) {
      comments.push({
        text,
        ...(author === undefined ? {} : { author }),
        ...(ctime === undefined ? {} : { publishedAt: new Date(ctime * 1000).toISOString() }),
      });
    }
    if (comments.length >= PLATFORM_CONTENT_MAX_COMMENTS) {
      break;
    }
  }
  return comments;
}

async function readBilibili(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const endpoint = `https://${BILIBILI_API_HOST}/x/web-interface/view?bvid=${encodeURIComponent(match.params['bvid'] ?? '')}`;
  const fetched = await fetchOrBlock(ctx, 'Bilibili', endpoint, PLATFORM_CONTENT_ACCEPT_JSON);
  if (isBlocked(fetched)) {
    return fetched;
  }
  const root = asRecord(parseJson(fetched.text));
  if (root === null) {
    return blocked(
      PlatformContentBlockedReason.UNAVAILABLE,
      'Bilibili answered with something that is not data.',
    );
  }
  const refusal = refusalFor(asNumber(root['code']) ?? -1);
  if (refusal !== null) {
    return refusal;
  }
  const data = asRecord(root['data']);
  const title = asString(data?.['title']);
  if (data === null || title === undefined) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Bilibili returned no public video for this link.',
    );
  }
  const stat = asRecord(data['stat']);
  const published = asNumber(data['pubdate']);
  const aid = asNumber(data['aid']);
  const comments = aid === undefined ? null : await readComments(ctx, aid);
  return socialRecord(match, {
    title,
    caption: withCounts(asString(data['desc']), [
      count(asNumber(stat?.['view']), 'views'),
      count(asNumber(stat?.['like']), 'likes'),
      count(asNumber(stat?.['reply']), 'comments'),
    ]),
    author: asString(asRecord(data['owner'])?.['name']),
    publishedAt: published === undefined ? undefined : new Date(published * 1000).toISOString(),
    thumbnailUrl: asString(data['pic']),
    comments: comments ?? [],
    warnings: comments === null ? ['comments could not be read without a sign-in'] : [],
  });
}

/** Bilibili: the public video-info API; comments only when its public reply endpoint answers without login. */
export const BILIBILI_ADAPTER: PlatformContentAdapter = {
  id: 'social-bilibili',
  hosts: [BILIBILI_API_HOST],
  capabilities: { transcript: false, comments: true },
  match: matchBilibili,
  read: readBilibili,
};
