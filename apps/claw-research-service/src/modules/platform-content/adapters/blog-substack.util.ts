import type {
  PlatformContentComment,
  PlatformContentContext,
} from '../types/platform-content.types';
import { PLATFORM_CONTENT_MAX_COMMENTS } from '../constants/platform-content.constants';
import { SUBSTACK_PUBLIC_AUDIENCE } from '../constants/platform-transcript.constants';
import type { PlatformCaptionTrack } from '../types/platform-transcript.types';
import { asArray, asRecord, asString, fetchBlogJson, isBlockedValue } from './blog-fetch.util';
import { blogComment } from './blog-record.util';

export const APEX = 'substack.com';
/** Per-publication hosts: the adapter's `hosts` carries the wildcard the lead's fetch layer must honour. */
export const SUBSTACK_HOST_RULE = '*.substack.com';
export const RESERVED: ReadonlySet<string> = new Set([
  'www',
  'api',
  'open',
  'support',
  'substack',
  'cdn',
  'email',
]);
export const PAID_AUDIENCES: ReadonlySet<string> = new Set([
  'only_paid',
  'founding',
  'only_free_paid',
]);

function captionTracksOf(upload: unknown): PlatformCaptionTrack[] {
  const transcription = asRecord(asRecord(upload)?.['transcription']);
  return asArray(transcription?.['signed_captions']).flatMap((node) => {
    const caption = asRecord(node);
    const url = asString(caption?.['url']);
    return url === undefined
      ? []
      : [
          {
            url,
            language: asString(caption?.['language']),
            original: caption?.['original'] === true,
          },
        ];
  });
}

/**
 * The captions of a podcast episode, else of a video post, only when the post is open to everyone: a paid post's
 * transcript is the paid content, so its caption address is never asked for.
 */
export function substackCaptionTracks(
  post: Record<string, unknown> | undefined,
): PlatformCaptionTrack[] {
  if (post?.['audience'] !== SUBSTACK_PUBLIC_AUDIENCE) {
    return [];
  }
  const episode = captionTracksOf(post['podcastUpload']);
  return episode.length > 0 ? episode : captionTracksOf(post['videoUpload']);
}

/** Top-level comments first, then replies, until the cap. */
export function flattenComments(list: unknown[]): PlatformContentComment[] {
  const out: PlatformContentComment[] = [];
  const queue = [...list];
  while (queue.length > 0 && out.length < PLATFORM_CONTENT_MAX_COMMENTS) {
    const node = asRecord(queue.shift());
    const comment = blogComment(
      asString(node?.['name']),
      asString(node?.['body']),
      asString(node?.['date']),
    );
    if (comment !== null) {
      out.push(comment);
    }
    queue.push(...asArray(node?.['children']));
  }
  return out;
}

export async function readComments(
  ctx: PlatformContentContext,
  base: string,
  id: unknown,
): Promise<{ list: PlatformContentComment[]; warnings: string[] }> {
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
    return { list: [], warnings: [] };
  }
  const data = await fetchBlogJson(
    ctx,
    `${base}/api/v1/post/${id}/comments?all_comments=true&sort=best_first`,
    'Substack',
  );
  return isBlockedValue(data)
    ? { list: [], warnings: ['comments unavailable'] }
    : { list: flattenComments(asArray(asRecord(data)?.['comments'])), warnings: [] };
}
