import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type { PlatformContentAdapter, PlatformContentMatch } from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { clampText, toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  collectBounded,
  fetchJson,
  makeComment,
  makeMatch,
  notFound,
  pick,
  str,
} from './forum-shared.adapters';

const PLATFORM = 'Hashnode';
const GQL = 'https://gql.hashnode.com/';
const BODY_CHARS = 8_000;
const BLOG_HOST = /^[a-z\d][a-z\d-]{0,60}\.hashnode\.dev$/u;
const SLUG = /^[a-z\d][a-z\d-]{0,200}$/u;
const NOT_POSTS = new Set([
  'series',
  'tag',
  'archive',
  'newsletter',
  'rss.xml',
  'sitemap.xml',
  'about',
]);

function matchHashnode(url: URL): PlatformContentMatch | null {
  const host = bareHost(url);
  const [slug, ...rest] = pathSegments(url);
  const valid =
    BLOG_HOST.test(host) &&
    slug !== undefined &&
    rest.length === 0 &&
    !NOT_POSTS.has(slug) &&
    SLUG.test(slug);
  return valid
    ? makeMatch(PLATFORM, PlatformContentKind.ARTICLE, `https://${host}/${slug}`, { host, slug })
    : null;
}

/** Host and slug are validated by `matchHashnode`, so they are safe inside the query text. */
function postQuery(host: string, slug: string): string {
  return `query{publication(host:"${host}"){post(slug:"${slug}"){title brief publishedAt coverImage{url} author{name} content{markdown}}}}`;
}

/** Asked separately: a comment-schema difference must never cost the post itself. */
function commentsQuery(host: string, slug: string): string {
  return `query{publication(host:"${host}"){post(slug:"${slug}"){comments(first:20){edges{node{dateAdded author{name} content{markdown}}}}}}}`;
}

/**
 * Hashnode's HTML answers 429 to a plain client (probe 2026-12-06). Its public GraphQL endpoint is asked with
 * a GET; when that gives nothing usable the honest outcome is a rate-limit refusal, never invented content.
 */
export const hashnodeAdapter: PlatformContentAdapter = {
  id: 'forum-hashnode',
  hosts: ['gql.hashnode.com'],
  capabilities: { transcript: false, comments: true },
  match: matchHashnode,
  async read(match, ctx) {
    const host = match.params.host ?? '';
    const url = `${GQL}?query=${encodeURIComponent(postQuery(host, match.params.slug ?? ''))}`;
    const result = await fetchJson(ctx, url);
    if (isBlocked(result)) {
      return result;
    }
    const root = asObject(result.data);
    const publication = asObject(pick(root, 'data', 'publication'));
    if (publication !== null && publication.post === null) {
      return notFound(PLATFORM);
    }
    const post = asObject(pick(root, 'data', 'publication', 'post'));
    if (post === null) {
      return blocked(
        PlatformContentBlockedReason.RATE_LIMITED,
        'Hashnode did not serve this post to an anonymous request.',
      );
    }
    const markdown = str(pick(post, 'content', 'markdown')) ?? str(post.brief);
    const extra = await fetchJson(
      ctx,
      `${GQL}?query=${encodeURIComponent(commentsQuery(host, match.params.slug ?? ''))}`,
    );
    const edges = isBlocked(extra)
      ? []
      : asArray(pick(extra.data, 'data', 'publication', 'post', 'comments', 'edges'));
    const comments = collectBounded(edges, (edge) =>
      makeComment(
        str(pick(edge, 'node', 'content', 'markdown')),
        str(pick(edge, 'node', 'author', 'name')),
        toIsoDate(str(pick(edge, 'node', 'dateAdded'))),
      ),
    );
    return buildRecord(match, {
      title: str(post.title),
      caption: markdown === undefined ? undefined : clampText(markdown, BODY_CHARS),
      author: str(pick(post, 'author', 'name')),
      publishedAt: toIsoDate(str(post.publishedAt)),
      thumbnailUrl: str(pick(post, 'coverImage', 'url')),
      comments,
      warnings: isBlocked(extra) ? ['The comments could not be read.'] : [],
    });
  },
};
