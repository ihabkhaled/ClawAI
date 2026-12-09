import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked } from '../utilities/blocked.utility';
import { decodeXmlEntities } from './blog-feed.util';
import { fetchBlogHtml } from './blog-fetch.util';
import { parseJsonLdArticle, parseOgTags } from './blog-jsonld.util';
import { blogRecord } from './blog-record.util';
import { articlePath, CHALLENGE } from './blog-article-jsonld.util';

export class ArticleJsonLdAdapter implements PlatformContentAdapter {
  readonly id = 'blog-article-jsonld';
  readonly hosts: readonly string[] = ['www.bbc.com', 'arstechnica.com'];
  readonly capabilities = { transcript: false, comments: false };
  match(url: URL): PlatformContentMatch | null {
    const path = articlePath(url);
    return path === null
      ? null
      : {
          platform: url.hostname.toLowerCase() === 'www.bbc.com' ? 'BBC' : 'Ars Technica',
          canonicalUrl: `https://${url.hostname.toLowerCase()}${path}`,
          kind: PlatformContentKind.ARTICLE,
          params: { path },
        };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const html = await fetchBlogHtml(ctx, match.canonicalUrl);
    if (typeof html !== 'string') {
      return html;
    }
    if (CHALLENGE.test(html.slice(0, 5_000))) {
      return blocked(
        PlatformContentBlockedReason.CAPTCHA,
        `${match.platform} asked for a bot check; nothing was read.`,
      );
    }
    const ld = parseJsonLdArticle(html);
    const og = parseOgTags(html);
    const title = ld?.headline ?? og.title;
    const body = ld?.articleBody;
    const summary = ld?.description ?? og.description;
    if (title === undefined && body === undefined && summary === undefined) {
      return blocked(
        PlatformContentBlockedReason.JS_ONLY,
        `${match.platform} gave no readable article markup.`,
      );
    }
    return blogRecord(match, {
      title: title === undefined ? undefined : decodeXmlEntities(title),
      text: body ?? (summary === undefined ? undefined : decodeXmlEntities(summary)),
      author: ld?.author ?? og.author,
      publishedAt: ld?.datePublished ?? og.published,
      thumbnailUrl: ld?.image ?? og.image,
      warnings: body === undefined ? ['article text not in the public markup - summary only'] : [],
    });
  }
}
