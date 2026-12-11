import { SUBSTACK_CAPTION_HOST } from '../constants/platform-transcript.constants';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { addTranscript } from '../utilities/transcript.utility';
import { asArray, asRecord, asString, fetchBlogJson, isBlockedValue } from './blog-fetch.util';
import { isSafeSegment, segments, subdomainOf } from './blog-host.util';
import { BLOG_PAYWALL_WARNING, blogRecord } from './blog-record.util';
import {
  APEX,
  PAID_AUDIENCES,
  readComments,
  RESERVED,
  SUBSTACK_HOST_RULE,
  substackCaptionTracks,
} from './blog-substack.util';

export class SubstackAdapter implements PlatformContentAdapter {
  readonly id = 'blog-substack';
  readonly hosts: readonly string[] = [SUBSTACK_HOST_RULE, SUBSTACK_CAPTION_HOST];
  readonly capabilities = { transcript: true, comments: true };
  match(url: URL): PlatformContentMatch | null {
    const name = subdomainOf(url, APEX, RESERVED);
    const parts = segments(url);
    const [lead, slug] = parts;
    if (
      name === null ||
      parts.length !== 2 ||
      lead !== 'p' ||
      slug === undefined ||
      !isSafeSegment(slug)
    ) {
      return null;
    }
    return {
      platform: 'Substack',
      canonicalUrl: `https://${name}.substack.com/p/${slug}`,
      kind: PlatformContentKind.ARTICLE,
      params: { name, slug },
    };
  }
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const { name = '', slug = '' } = match.params;
    const base = `https://${name}.substack.com`;
    const data = await fetchBlogJson(ctx, `${base}/api/v1/posts/${slug}`, 'Substack');
    if (isBlockedValue(data)) {
      return data;
    }
    const post = asRecord(data);
    const body = asString(post?.['body_html']);
    const paid = PAID_AUDIENCES.has(asString(post?.['audience']) ?? '');
    const previewOnly = body === undefined || paid;
    const byline = asRecord(asArray(post?.['publishedBylines'])[0]);
    const comments = await readComments(ctx, base, post?.['id']);
    const record = blogRecord(match, {
      title: asString(post?.['title']),
      html:
        body ??
        asString(post?.['truncated_body_text']) ??
        asString(post?.['description']) ??
        asString(post?.['subtitle']),
      author: asString(byline?.['name']),
      publishedAt: asString(post?.['post_date']),
      thumbnailUrl: asString(post?.['cover_image']),
      comments: comments.list,
      warnings: [...(previewOnly ? [BLOG_PAYWALL_WARNING] : []), ...comments.warnings],
    });
    return addTranscript(ctx, record, async () => substackCaptionTracks(post));
  }
}
