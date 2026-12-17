import { isPrivateOrLoopbackHost } from '../../../common/utilities/url-safety.utility';
import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import { plainTextOf } from '../../platforms/utilities/platform-text.utility';
import {
  FREE_SOURCE_HARD_MAX_HITS,
  FREE_SOURCE_LANGUAGE_TAG,
  FREE_SOURCE_SNIPPET_MAX_CHARS,
  FREE_SOURCE_TITLE_MAX_CHARS,
  FREE_SOURCE_URL_MAX_CHARS,
} from '../constants/free-discovery.constants';
import type { FreeSourceHit } from '../types/free-discovery.types';

/** One address from a free source reply, or null: web address only, no credentials, no private or internal host. */
export function vettedFreeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > FREE_SOURCE_URL_MAX_CHARS) {
    return null;
  }
  if (!URL.canParse(raw)) {
    return null;
  }
  const url = new URL(raw);
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  if (!web || url.username !== '' || url.password !== '' || isPrivateOrLoopbackHost(url.hostname)) {
    return null;
  }
  url.hash = '';
  return url.href;
}

/**
 * Cleans the hits of one reply: every field is untrusted text, cut and stripped of markup; an address that fails the
 * vetting is dropped; the same page twice counts once; the list is cut to `max`.
 */
export function vetFreeHits(hits: readonly FreeSourceHit[], max: number): FreeSourceHit[] {
  const kept: FreeSourceHit[] = [];
  const seen = new Set<string>();
  const limit = Math.min(max, FREE_SOURCE_HARD_MAX_HITS);
  for (const hit of hits) {
    if (kept.length >= limit) {
      break;
    }
    const url = vettedFreeUrl(hit.url);
    if (url === null) {
      continue;
    }
    const key = canonicalUrlKey(url);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    kept.push({
      url,
      title: plainTextOf(hit.title, FREE_SOURCE_TITLE_MAX_CHARS) ?? '',
      snippet: plainTextOf(hit.snippet, FREE_SOURCE_SNIPPET_MAX_CHARS) ?? '',
      publishedAt: isoOrNull(hit.publishedAt),
      language: languageTagOrNull(hit.language),
    });
  }
  return kept;
}

function isoOrNull(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function languageTagOrNull(value: string | null): string | null {
  const tag = value?.toLowerCase() ?? '';
  return FREE_SOURCE_LANGUAGE_TAG.test(tag) ? tag : null;
}
