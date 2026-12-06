import { PLATFORM_CONTENT_MAX_COMMENTS } from '../constants/platform-content.constants';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentComment,
  PlatformContentMatch,
} from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import { clampText, toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  commentsCapWarning,
  fetchJson,
  makeComment,
  makeMatch,
  notFound,
  num,
  pick,
  richText,
  SEGMENT,
  str,
} from './forum-shared.adapters';

const PLATFORM = 'DEV Community';
const API = 'https://dev.to/api';
const BODY_CHARS = 8_000;
const RESERVED = new Set([
  'api',
  't',
  'tags',
  'search',
  'settings',
  'dashboard',
  'listings',
  'videos',
  'podcasts',
  'about',
  'top',
  'latest',
  'new',
  'pod',
  'readinglist',
  'reading-list',
  'enter',
  'sponsors',
  'shop',
  'contact',
  'code-of-conduct',
]);

function matchDevTo(url: URL): PlatformContentMatch | null {
  const [user, slug, ...rest] = pathSegments(url);
  const valid =
    bareHost(url) === 'dev.to' &&
    user !== undefined &&
    slug !== undefined &&
    rest.length === 0 &&
    !RESERVED.has(user.toLowerCase()) &&
    SEGMENT.test(user) &&
    SEGMENT.test(slug);
  return valid
    ? makeMatch(PLATFORM, PlatformContentKind.ARTICLE, `https://dev.to/${user}/${slug}`, {
        user,
        slug,
      })
    : null;
}

/** Depth first (a thread reads in order), stopping at the cap. */
function flatten(nodes: readonly unknown[], out: PlatformContentComment[]): void {
  for (const node of nodes) {
    if (out.length >= PLATFORM_CONTENT_MAX_COMMENTS) {
      return;
    }
    const comment = makeComment(
      richText(str(pick(node, 'body_html')) ?? ''),
      str(pick(node, 'user', 'name')),
      toIsoDate(str(pick(node, 'created_at'))),
    );
    if (comment !== null) {
      out.push(comment);
    }
    flatten(asArray(pick(node, 'children')), out);
  }
}

export const devToAdapter: PlatformContentAdapter = {
  id: 'forum-devto',
  hosts: ['dev.to'],
  capabilities: { transcript: false, comments: true },
  match: matchDevTo,
  async read(match, ctx) {
    const article = await fetchJson(
      ctx,
      `${API}/articles/${match.params.user}/${match.params.slug}`,
    );
    if (isBlocked(article)) {
      return article;
    }
    const data = asObject(article.data);
    const id = num(data?.id);
    if (data === null || id === undefined) {
      return notFound(PLATFORM);
    }
    const warnings: string[] = [];
    const comments: PlatformContentComment[] = [];
    if (num(data.comments_count) !== 0) {
      const result = await fetchJson(ctx, `${API}/comments?a_id=${id}`);
      if (isBlocked(result)) {
        warnings.push('The comments could not be read.');
      } else {
        flatten(asArray(result.data), comments);
      }
    }
    const body = str(data.body_markdown) ?? str(data.description);
    return buildRecord(match, {
      title: str(data.title),
      caption: body === undefined ? undefined : clampText(body, BODY_CHARS),
      author: str(pick(data, 'user', 'name')),
      publishedAt: toIsoDate(str(data.published_at)),
      thumbnailUrl: str(data.cover_image) ?? str(data.social_image),
      comments,
      warnings: [...warnings, ...commentsCapWarning(comments.length, num(data.comments_count))],
    });
  },
};
