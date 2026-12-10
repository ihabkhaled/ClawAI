import { toHttpEvidence } from '../../../../outcome/http-evidence';
import { setBounded } from '../../../bounded-map';
import { reachedAdminRoute } from '../../../request-path';
import type { LogWatcherConfig } from '../../config';
import { readablePath } from '../../readable-path';
import type { DetectorFinding, ParsedNginxAccessLine } from '../../types';
import { isLoginRequest } from '../credential-attack.detector';
import type { AttackRecord } from './attack-history';
import { API_PREFIX, MAX_TRACKED_SOURCES } from './behaviour.constants';

type SuccessConfig = Pick<
  LogWatcherConfig,
  'adminRoutePrefixes' | 'adminRouteExemptPrefixes' | 'attackMemoryMs' | 'loginPaths'
>;

export type SensitiveRoute = 'login' | 'admin' | 'export';

const ROUTE_SUBJECTS: Readonly<Record<SensitiveRoute, string>> = {
  login: 'A sign-in',
  admin: 'An admin request',
  export: 'An export request',
};

const EXPORT_SEGMENTS: ReadonlySet<string> = new Set(['export', 'exports']);

/** Which sensitive route this request SUCCEEDED on, or null. A preflight or HEAD proves nothing. */
export function sensitiveSuccess(
  line: ParsedNginxAccessLine,
  config: SuccessConfig,
): SensitiveRoute | null {
  if (line.status < 200 || line.status > 299) return null;
  if (line.method === 'OPTIONS' || line.method === 'HEAD') return null;
  if (isLoginRequest(line, config.loginPaths)) return 'login';
  const path = readablePath(line.path);
  const request = { method: line.method, status: line.status, rawPath: line.path, readPath: path };
  if (reachedAdminRoute(request, config.adminRoutePrefixes, config.adminRouteExemptPrefixes)) {
    return 'admin';
  }
  const isExport =
    path.startsWith(API_PREFIX) && path.split('/').some((part) => EXPORT_SEGMENTS.has(part));
  return isExport ? 'export' : null;
}

/**
 * A sign-in, admin or export request that worked for an address that attacked minutes earlier. A sign-in
 * after attack text belongs to `credential-attack-succeeded`, so it is not reported a second time here.
 */
export class SuccessAfterAttackDetector {
  private readonly reported = new Map<string, number>();

  constructor(private readonly config: SuccessConfig) {}

  observe(
    line: ParsedNginxAccessLine,
    atMs: number,
    attack: AttackRecord | null,
  ): DetectorFinding | null {
    if (!attack) return null;
    const route = sensitiveSuccess(line, this.config);
    if (!route) return null;
    const { attackMemoryMs } = this.config;
    const signatureRecent =
      attack.signatureAtMs !== null && atMs - attack.signatureAtMs < attackMemoryMs;
    if (route === 'login' && signatureRecent) return null;
    const key = `${line.remoteAddr} ${route}`;
    const last = this.reported.get(key);
    if (last !== undefined && atMs - last < attackMemoryMs) return null;
    setBounded(this.reported, key, atMs, MAX_TRACKED_SOURCES);
    const evidence = toHttpEvidence(line);
    return {
      severity: 'confirmed-threat',
      kind: 'success-after-attack',
      outcome: evidence.outcome,
      source: line.remoteAddr,
      // eslint-disable-next-line security/detect-object-injection -- `route` is a closed union.
      summary: `${ROUTE_SUBJECTS[route]} succeeded for "${line.remoteAddr}" after it attacked: "${evidence.method} ${evidence.path}" -> ${line.status}`,
      evidence: {
        ...evidence,
        route,
        attackSign: attack.lastSign,
        attackAt: new Date(attack.lastAtMs).toISOString(),
      },
    };
  }
}
