const TRICKY_PATH = /\.\.|\/\/|\\|%2e|%2f|%5c|%00/iu;

/** The request target without its query string and fragment. */
export function pathnameOf(rawPath: string): string {
  return rawPath.split(/[?#]/u, 1)[0] ?? '';
}

/** Dot segments, doubled or encoded slashes, backslashes or a NUL: such a path never earns an exemption. */
export function isTrickyPath(rawPath: string): boolean {
  return TRICKY_PATH.test(pathnameOf(rawPath));
}

/** True when the path is one of the prefixes or below one, on a segment boundary. */
export function isUnderPrefix(rawPath: string, prefixes: readonly string[]): boolean {
  const pathname = pathnameOf(rawPath);
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * A request that proves the caller was let into an admin route: a 2xx on a plain path under one of the
 * prefixes. A CORS preflight or HEAD answers 2xx without any credential, so neither counts.
 */
export function isAdminSuccess(
  request: { method: string; path: string; status: number },
  adminPrefixes: readonly string[],
  exemptPrefixes: readonly string[] = [],
): boolean {
  if (request.status < 200 || request.status > 299) return false;
  if (request.method === 'OPTIONS' || request.method === 'HEAD') return false;
  if (isTrickyPath(request.path)) return false;
  if (isUnderPrefix(request.path, exemptPrefixes)) return false;
  return isUnderPrefix(request.path, adminPrefixes);
}
