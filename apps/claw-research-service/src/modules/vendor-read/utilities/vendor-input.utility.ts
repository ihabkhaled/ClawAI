import { GENERIC_SECRET_VALUE_PATTERNS } from '../../search/constants/generic-http.constants';
import { cleanVendorText } from './vendor-items.utility';

/** invariant(privacy): the longest search words handed to a vendor. */
const VENDOR_QUERY_MAX_CHARS = 200;
/** invariant(privacy): a link parameter that carries a login or a one-time grant; such a link is not public content. */
const PRIVATE_LINK_PARAM =
  /^(?:token|access_token|auth|key|api_key|apikey|sig|signature|session|sid|password|code)$/iu;

/** An `@` with something before it and a dot after it. Plain searches, so a long hostile word costs one pass. */
function looksLikeEmail(word: string): boolean {
  const at = word.indexOf('@', 1);
  return at !== -1 && word.includes('.', at + 2);
}

/**
 * The search words a vendor may receive, or null when they must not go out. A vendor gets only search words or a
 * public link, never a user id, an email address, a name, or anything shaped like a key (ADR-309 item 4). The words
 * are cleaned of control characters and cut at a word boundary.
 */
export function vendorQueryOf(query: string): string | null {
  const collapsed = cleanVendorText(query.replaceAll(/\s+/gu, ' '), 10 * VENDOR_QUERY_MAX_CHARS);
  if (collapsed === undefined || collapsed.split(' ').some(looksLikeEmail)) {
    return null;
  }
  if (
    collapsed.split(' ').some((word) => GENERIC_SECRET_VALUE_PATTERNS.some((p) => p.test(word)))
  ) {
    return null;
  }
  if (collapsed.length <= VENDOR_QUERY_MAX_CHARS) {
    return collapsed;
  }
  const cut = collapsed.slice(0, VENDOR_QUERY_MAX_CHARS);
  const space = cut.lastIndexOf(' ');
  return (space > VENDOR_QUERY_MAX_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd();
}

/**
 * A link a vendor may be given, or null: an http(s) address with no login in it, no key-like parameter, and
 * nothing but the address (no fragment). A link that needs a sign-in to open is not asked of any vendor.
 */
export function vendorPublicLink(link: string): string | null {
  try {
    const url = new URL(link);
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.username !== '' ||
      url.password !== ''
    ) {
      return null;
    }
    for (const name of url.searchParams.keys()) {
      if (PRIVATE_LINK_PARAM.test(name)) {
        return null;
      }
    }
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}
