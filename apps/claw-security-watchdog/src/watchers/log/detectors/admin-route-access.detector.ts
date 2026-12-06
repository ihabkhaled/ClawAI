import type { DetectorFinding, ParsedNginxAccessLine } from '../types';
import type { LogWatcherConfig } from '../config';

const TRICKY_PATH = /\.\.|\/\/|\\|%2e|%2f|%5c|%00/iu;

/**
 * True only for a plain path under an exempt prefix, on a segment boundary. A path with dot segments,
 * doubled or encoded slashes, backslashes or a NUL is never exempt, so it cannot hide an admin route.
 */
function isExemptPath(rawPath: string, prefixes: readonly string[]): boolean {
  const queryStart = rawPath.indexOf('?');
  const path = queryStart === -1 ? rawPath : rawPath.slice(0, queryStart);
  if (TRICKY_PATH.test(path)) return false;
  return prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * Flags an unauthorized attempt to reach an admin/privileged route (401/403
 * response on a path under one of `config.adminRoutePrefixes`, see
 * docs/08-runtime-devops/nginx-reference.md for the real route table this is
 * matched against in production). A single rejected attempt is 'suspicious';
 * combining it with an attack-signature match on the same line is left to the
 * caller (`LogWatcherEngine`), which raises that to 'confirmed-threat'.
 */
export function detectUnexpectedAdminAccess(
  line: ParsedNginxAccessLine,
  config: Pick<LogWatcherConfig, 'adminRoutePrefixes' | 'adminRouteExemptPrefixes'>,
): DetectorFinding | null {
  const isAdminRoute = config.adminRoutePrefixes.some((prefix) => line.path.startsWith(prefix));
  if (!isAdminRoute) return null;
  if (line.status !== 401 && line.status !== 403) return null;
  if (line.status === 401 && isExemptPath(line.path, config.adminRouteExemptPrefixes)) return null;

  return {
    severity: 'suspicious',
    kind: 'unexpected-admin-access',
    source: line.remoteAddr,
    summary: `Unauthorized admin-route access attempt: "${line.method} ${line.path}" -> ${line.status}`,
    evidence: {
      method: line.method,
      path: line.path,
      status: line.status,
      userAgent: line.userAgent,
    },
  };
}
