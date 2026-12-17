import {
  DEEP_JOB_REDIRECT_HOSTS,
  DEEP_JOB_RESOLVED_URL_MAX_CHARS,
} from '../constants/deep-discovery.constants';
import { isWebUrl } from './deep-job-sources.utility';

/** True for a result link that is a redirect to the real article (news search results). */
export function isRedirectLink(raw: string): boolean {
  return URL.canParse(raw) && DEEP_JOB_REDIRECT_HOSTS.has(new URL(raw).hostname.toLowerCase());
}

/**
 * The article address a resolved read ended at, or null when it did not leave the redirect host or is not a
 * plain web address. The caller got it from `FetchService` (SSRF, robots and size rules already applied); this
 * only refuses a result that is still a redirect link or is hostile in shape.
 */
export function resolvedArticleUrl(finalUrl: string): string | null {
  return finalUrl.length > DEEP_JOB_RESOLVED_URL_MAX_CHARS ||
    !isWebUrl(finalUrl) ||
    isRedirectLink(finalUrl)
    ? null
    : finalUrl;
}

const BASE64URL_ONLY = /^[A-Za-z0-9_-]+$/u;
const EMBEDDED_URL = /https?:\/\/[!-~]+/u;
/** A token longer than this is not a news article id. */
// invariant(security): bounds the text decoded from a hostile result link.
const TOKEN_MAX_CHARS = 2000;

/**
 * The older news redirect links carry the article address inside their id (base64url text with the address in
 * it); the newer ones do not and need a fetch. Decoding is pure: no request, no eval. The result still passes the
 * same web-address check as any answer.
 */
export function embeddedArticleUrl(redirect: string): string | null {
  if (!isRedirectLink(redirect)) {
    return null;
  }
  const token =
    new URL(redirect).pathname
      .split('/')
      .reverse()
      .find((part) => part.length > 0) ?? '';
  if (token.length === 0 || token.length > TOKEN_MAX_CHARS || !BASE64URL_ONLY.test(token)) {
    return null;
  }
  const decoded = Buffer.from(token, 'base64url').toString('latin1');
  const found = EMBEDDED_URL.exec(decoded)?.at(0);
  return found === undefined ? null : resolvedArticleUrl(found);
}
