import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked } from '../utilities/blocked.utility';
import { clampText, htmlToText, toIsoDate } from '../utilities/text.utility';
import { BLOG_ACCEPT_XML, fetchBlogText } from './blog-fetch.util';
import { parseRssFeed } from './blog-feed.util';
import { blogRecord } from './blog-record.util';
import { ANCHOR, EPISODES_LISTED, feedPath, MEGAPHONE } from './blog-podcast-rss.util';

export class PodcastRssAdapter implements PlatformContentAdapter {
  readonly id = 'blog-podcast-rss';
  readonly hosts: readonly string[] = [MEGAPHONE, ANCHOR];
  readonly capabilities = { transcript: false, comments: false };
  match(url: URL): PlatformContentMatch | null {
    const found = feedPath(url);
    return found === null
      ? null
      : {
          platform: 'Podcast feed',
          canonicalUrl: `https://${found.host}${found.path}`,
          kind: PlatformContentKind.AUDIO,
          params: { host: found.host, path: found.path },
        };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const xml = await fetchBlogText(ctx, match.canonicalUrl, BLOG_ACCEPT_XML);
    if (typeof xml !== 'string') {
      return xml;
    }
    const feed = parseRssFeed(xml);
    if (feed === null) {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'The podcast feed returned no readable public data.',
      );
    }
    const recent = feed.items.slice(0, EPISODES_LISTED).map((item) => {
      const date = toIsoDate(item.publishedAt)?.slice(0, 10);
      const title = clampText(htmlToText(item.title ?? 'Untitled'), 200);
      return `- ${title}${date === undefined ? '' : ` (${date})`}`;
    });
    const description = feed.description === undefined ? undefined : htmlToText(feed.description);
    return blogRecord(match, {
      title: feed.title,
      text: [description, recent.length > 0 ? `Recent episodes:\n${recent.join('\n')}` : undefined]
        .filter((part): part is string => part !== undefined && part.length > 0)
        .join('\n\n'),
      author: feed.author,
    });
  }
}
