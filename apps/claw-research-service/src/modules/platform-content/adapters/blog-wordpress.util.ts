import { PLATFORM_CONTENT_MAX_COMMENTS } from '../constants/platform-content.constants';
import type {
  PlatformContentComment,
  PlatformContentContext,
} from '../types/platform-content.types';
import { asArray, asRecord, asString, fetchBlogJson, isBlockedValue } from './blog-fetch.util';
import { subdomainOf } from './blog-host.util';
import { blogComment } from './blog-record.util';

export const API_HOST = 'public-api.wordpress.com';
export const RESERVED: ReadonlySet<string> = new Set([
  'www',
  'public-api',
  'developer',
  'support',
  'login',
  'wordpress',
]);
export const SITE_LABEL = /^[a-z0-9-]{1,63}$/u;
export const SITE_MAX_LABELS = 5;
export const DATE_SEGMENT = /^\d{2,4}$/u;

/** `site.wordpress.com` (also a multi-label host such as `en.blog.wordpress.com`) from a URL, or null. */
export function siteOf(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  const labels = host.split('.');
  const first = labels[0] ?? '';
  const single = subdomainOf(url, 'wordpress.com', RESERVED);
  const nested =
    host.endsWith('.wordpress.com') &&
    labels.length <= SITE_MAX_LABELS &&
    labels.every((label) => SITE_LABEL.test(label)) &&
    !RESERVED.has(first);
  return single !== null || nested ? host : null;
}

export async function readComments(
  ctx: PlatformContentContext,
  root: string,
  id: unknown,
): Promise<{ list: PlatformContentComment[]; warnings: string[] }> {
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
    return { list: [], warnings: [] };
  }
  const data = await fetchBlogJson(
    ctx,
    `${root}/posts/${id}/replies/?number=${PLATFORM_CONTENT_MAX_COMMENTS}`,
    'WordPress.com',
  );
  if (isBlockedValue(data)) {
    return { list: [], warnings: ['comments unavailable'] };
  }
  const list = asArray(asRecord(data)?.['comments'])
    .map((raw) => {
      const node = asRecord(raw);
      return blogComment(
        asString(asRecord(node?.['author'])?.['name']),
        asString(node?.['content']),
        asString(node?.['date']),
      );
    })
    .filter((comment): comment is PlatformContentComment => comment !== null)
    .slice(0, PLATFORM_CONTENT_MAX_COMMENTS);
  return { list, warnings: [] };
}
