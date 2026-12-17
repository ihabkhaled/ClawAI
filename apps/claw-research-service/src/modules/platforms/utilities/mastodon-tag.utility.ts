import {
  MASTODON_MAX_TAGS_PER_CALL,
  MASTODON_NOT_TAG_CHAR,
  MASTODON_TAG_MAX_LENGTH,
} from '../constants/platform-api.constants';
import { toKeywordQuery } from './keyword-query.utility';

/**
 * The hashtags a query can be searched as: all its keywords joined (`climate change` -> `climatechange`) and the first
 * keyword, lower-case, letters and digits only, at most `MASTODON_MAX_TAGS_PER_CALL`. Mastodon's `/api/v2/search`
 * returns no statuses without a token, so the public hashtag timeline is the one keyword route open to everyone.
 */
export function mastodonTagsOf(query: string): string[] {
  const words = toKeywordQuery(query)
    .split(' ')
    .map((word) => word.replaceAll(MASTODON_NOT_TAG_CHAR, '').toLowerCase())
    .filter((word) => word.length > 0);
  const joined = words.join('').slice(0, MASTODON_TAG_MAX_LENGTH);
  const first = (words[0] ?? '').slice(0, MASTODON_TAG_MAX_LENGTH);
  return [...new Set([joined, first])]
    .filter((tag) => tag.length > 0)
    .slice(0, MASTODON_MAX_TAGS_PER_CALL);
}
