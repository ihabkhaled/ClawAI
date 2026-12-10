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
 * A 2xx on an admin route however the path was spelled. `readPath` is the path as a server would read
 * it (`readablePath`): this is for NOTICING an admin success, so `//api/v1/admin` and `%61dmin` count.
 * Never use it to excuse anything: that is `isAdminSuccess`, which refuses tricky spellings.
 */
export function reachedAdminRoute(
  request: { method: string; rawPath: string; readPath: string; status: number },
  adminPrefixes: readonly string[],
  exemptPrefixes: readonly string[] = [],
): boolean {
  if (request.status < 200 || request.status > 299) return false;
  if (request.method === 'OPTIONS' || request.method === 'HEAD') return false;
  const path = withoutDotSegments(request.readPath);
  if (!isTrickyPath(request.rawPath) && isUnderPrefix(path, exemptPrefixes)) return false;
  return isUnderPrefix(
    path,
    adminPrefixes.map((prefix) => prefix.toLowerCase()),
  );
}

/** `/a/./b/../c` as a server resolves it: `/a/c`. */
function withoutDotSegments(path: string): string {
  const kept: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '..') kept.pop();
    else if (segment !== '.' && segment !== '') kept.push(segment);
  }
  return `/${kept.join('/')}`;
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
