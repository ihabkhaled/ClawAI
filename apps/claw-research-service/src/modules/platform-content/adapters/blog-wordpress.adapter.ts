import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { asRecord, asString, fetchBlogJson, isBlockedValue } from './blog-fetch.util';
import { isSafeSegment, segments } from './blog-host.util';
import { blogRecord } from './blog-record.util';
import { API_HOST, DATE_SEGMENT, readComments, siteOf } from './blog-wordpress.util';

export class WordpressAdapter implements PlatformContentAdapter {
  readonly id = 'blog-wordpress';
  readonly hosts: readonly string[] = [API_HOST];
  readonly capabilities = { transcript: false, comments: true };
  match(url: URL): PlatformContentMatch | null {
    const site = siteOf(url);
    const parts = segments(url);
    const slug = parts.at(-1);
    const dated = parts.length === 4 && parts.slice(0, 3).every((part) => DATE_SEGMENT.test(part));
    if (site === null || !dated || slug === undefined || !isSafeSegment(slug)) {
      return null;
    }
    return {
      platform: 'WordPress.com',
      canonicalUrl: `https://${site}/${parts.slice(0, 3).join('/')}/${slug}/`,
      kind: PlatformContentKind.ARTICLE,
      params: { site, slug },
    };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const { site = '', slug = '' } = match.params;
    const root = `https://${API_HOST}/rest/v1.1/sites/${site}`;
    const data = await fetchBlogJson(ctx, `${root}/posts/slug:${slug}`, 'WordPress.com');
    if (isBlockedValue(data)) {
      return data;
    }
    const post = asRecord(data);
    const comments = await readComments(ctx, root, post?.['ID']);
    return blogRecord(match, {
      title: asString(post?.['title']),
      html: asString(post?.['content']) ?? asString(post?.['excerpt']),
      author: asString(asRecord(post?.['author'])?.['name']),
      publishedAt: asString(post?.['date']),
      thumbnailUrl: asString(post?.['featured_image']),
      comments: comments.list,
      warnings: comments.warnings,
    });
  }
}
