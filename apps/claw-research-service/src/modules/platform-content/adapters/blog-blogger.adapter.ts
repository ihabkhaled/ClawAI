import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked } from '../utilities/blocked.utility';
import { asArray, asRecord, asString, fetchBlogJson, isBlockedValue } from './blog-fetch.util';
import { isSafeSegment, segments, subdomainOf } from './blog-host.util';
import { blogRecord } from './blog-record.util';
import {
  alternateHref,
  APEX,
  BLOGGER_HOST_RULE,
  cleanText,
  RESERVED,
  SLUG_FILE,
  YEAR_MONTH,
} from './blog-blogger.util';

export class BloggerAdapter implements PlatformContentAdapter {
  readonly id = 'blog-blogger';
  readonly hosts: readonly string[] = [BLOGGER_HOST_RULE];
  readonly capabilities = { transcript: false, comments: false };
  match(url: URL): PlatformContentMatch | null {
    const blog = subdomainOf(url, APEX, RESERVED);
    const [year, month, file, extra] = segments(url);
    const slug = file === undefined ? undefined : SLUG_FILE.exec(file)?.[1];
    const valid =
      year !== undefined && month !== undefined && YEAR_MONTH.test(year) && YEAR_MONTH.test(month);
    if (
      blog === null ||
      !valid ||
      slug === undefined ||
      extra !== undefined ||
      !isSafeSegment(slug)
    ) {
      return null;
    }
    return {
      platform: 'Blogger',
      canonicalUrl: `https://${blog}.blogspot.com/${year}/${month}/${slug}.html`,
      kind: PlatformContentKind.ARTICLE,
      params: {
        blog,
        path: `/${year}/${month}/${slug}.html`,
        query: slug.replaceAll(/[-_.]+/gu, ' '),
      },
    };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const { blog = '', path = '', query = '' } = match.params;
    const url = `https://${blog}.blogspot.com/feeds/posts/default?alt=json&max-results=10&q=${encodeURIComponent(query)}`;
    const data = await fetchBlogJson(ctx, url, 'Blogger');
    if (isBlockedValue(data)) {
      return data;
    }
    const entries = asArray(asRecord(asRecord(data)?.['feed'])?.['entry']);
    const entry = entries
      .map(asRecord)
      .find((candidate) => alternateHref(candidate)?.endsWith(path) === true);
    if (entry === undefined) {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'Blogger has no public post at this link.',
      );
    }
    const author = cleanText(asRecord(asArray(entry['author'])[0])?.['name']);
    return blogRecord(match, {
      title: cleanText(entry['title']),
      html: cleanText(entry['content']) ?? cleanText(entry['summary']),
      author,
      publishedAt: cleanText(entry['published']),
      thumbnailUrl: asString(asRecord(entry['media$thumbnail'])?.['url']),
    });
  }
}
