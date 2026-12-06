import type { DetectorFinding, ParsedNginxAccessLine } from '../types';
import type { LogWatcherConfig } from '../config';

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
  if (config.adminRouteExemptPrefixes.some((prefix) => line.path.startsWith(prefix))) return null;
  if (line.status !== 401 && line.status !== 403) return null;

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
