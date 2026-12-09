import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked } from '../utilities/blocked.utility';
import { BLOG_ACCEPT_XML, fetchBlogText } from './blog-fetch.util';
import { firstImageSrc, parseRssFeed } from './blog-feed.util';
import { isSafeSegment, segments, subdomainOf } from './blog-host.util';
import { blogRecord } from './blog-record.util';
import { APEX, POST_ID, RESERVED, TUMBLR_HOST_RULE } from './blog-tumblr.util';

export class TumblrAdapter implements PlatformContentAdapter {
  readonly id = 'blog-tumblr';
  readonly hosts: readonly string[] = [TUMBLR_HOST_RULE];
  readonly capabilities = { transcript: false, comments: false };
  match(url: URL): PlatformContentMatch | null {
    const blog = subdomainOf(url, APEX, RESERVED);
    const [lead, id, slug] = segments(url);
    if (blog === null || lead !== 'post' || id === undefined || !POST_ID.test(id)) {
      return null;
    }
    if (slug !== undefined && !isSafeSegment(slug)) {
      return null;
    }
    return {
      platform: 'Tumblr',
      canonicalUrl: `https://${blog}.tumblr.com/post/${id}`,
      kind: PlatformContentKind.POST,
      params: { blog, id },
    };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const { blog = '', id = '' } = match.params;
    const xml = await fetchBlogText(ctx, `https://${blog}.tumblr.com/rss`, BLOG_ACCEPT_XML);
    if (typeof xml !== 'string') {
      return xml;
    }
    const item = parseRssFeed(xml)?.items.find((entry) =>
      (entry.link ?? '').includes(`/post/${id}`),
    );
    if (item === undefined) {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'This post is not in the blog public feed (a feed lists only the latest posts).',
      );
    }
    const html = item.contentHtml ?? '';
    return blogRecord(match, {
      title: item.title,
      html,
      author: item.author ?? blog,
      publishedAt: item.publishedAt,
      thumbnailUrl: firstImageSrc(html),
    });
  }
}
