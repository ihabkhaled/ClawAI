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
import { BLOG_PAYWALL_WARNING, blogRecord } from './blog-record.util';
import { FEED_HOST, PREVIEW_MARKERS, target } from './blog-medium.util';

export class MediumAdapter implements PlatformContentAdapter {
  readonly id = 'blog-medium';
  readonly hosts: readonly string[] = [FEED_HOST];
  readonly capabilities = { transcript: false, comments: false };
  match(url: URL): PlatformContentMatch | null {
    const found = target(url);
    return found === null
      ? null
      : {
          platform: 'Medium',
          canonicalUrl: found.canonical,
          kind: PlatformContentKind.ARTICLE,
          params: { feed: found.feed, id: found.id },
        };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const { feed = '', id = '' } = match.params;
    const xml = await fetchBlogText(ctx, `https://${FEED_HOST}/feed/${feed}`, BLOG_ACCEPT_XML);
    if (typeof xml !== 'string') {
      return xml;
    }
    const parsed = parseRssFeed(xml);
    const item = parsed?.items.find((entry) =>
      `${entry.link ?? ''} ${entry.guid ?? ''}`.toLowerCase().includes(id),
    );
    if (parsed === null || item === undefined) {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'This story is not in the public Medium feed (a feed lists only the latest stories).',
      );
    }
    const html = item.contentHtml ?? '';
    const preview = PREVIEW_MARKERS.test(html);
    return blogRecord(match, {
      title: item.title,
      html,
      author: item.author,
      publishedAt: item.publishedAt,
      thumbnailUrl: firstImageSrc(html),
      warnings: preview ? [BLOG_PAYWALL_WARNING] : [],
    });
  }
}
