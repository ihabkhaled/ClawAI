import { storedPath, toHttpEvidence } from '../../../outcome/http-evidence';
import { setBounded } from '../../bounded-map';
import { isAdminSuccess, isTrickyPath, isUnderPrefix } from '../../request-path';
import { readablePath } from '../readable-path';
import type { DetectorFinding, ParsedNginxAccessLine } from '../types';
import type { LogWatcherConfig } from '../config';

type AdminRouteConfig = Pick<LogWatcherConfig, 'adminRoutePrefixes' | 'adminRouteExemptPrefixes'>;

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
  config: AdminRouteConfig,
): DetectorFinding | null {
  // The router ignores case, doubled slashes and encoding, so the gate must too.
  const path = readablePath(line.path);
  const isAdminRoute = config.adminRoutePrefixes.some((prefix) =>
    path.startsWith(prefix.toLowerCase()),
  );
  if (!isAdminRoute) return null;
  if (line.status !== 401 && line.status !== 403) return null;
  // Only a plain path under an exempt prefix: a tricky one can never hide an admin route.
  const exempt =
    !isTrickyPath(line.path) && isUnderPrefix(line.path, config.adminRouteExemptPrefixes);
  if (line.status === 401 && exempt) return null;

  const evidence = toHttpEvidence(line);
  return {
    severity: 'suspicious',
    kind: 'unexpected-admin-access',
    outcome: evidence.outcome,
    source: line.remoteAddr,
    summary: `Unauthorized admin-route access attempt: "${evidence.method} ${evidence.path}" -> ${line.status}`,
    evidence,
  };
}

const REJECTION_THRESHOLD = 10;
const REJECTION_WINDOW_MS = 5 * 60_000;
const SUCCESS_MEMORY_MS = 30 * 60_000;
const MAX_TRACKED_SOURCES = 5_000;

interface Rejections {
  times: number[];
  reportedAtMs: number | null;
}

/**
 * Decides which rejections are worth an event. A 403 reports at once. A 401 is usually a browser with
 * an expired token, so it reports only when one source collects 10 in 5 minutes and had no successful
 * admin request in the last 30 minutes. A tricky path, or a request that also matched another detector
 * (`immediate`), reports at once.
 */
export class AdminRouteAccessGate {
  private readonly rejections = new Map<string, Rejections>();
  private readonly lastSuccess = new Map<string, number>();

  constructor(private readonly config: AdminRouteConfig) {}

  observe(line: ParsedNginxAccessLine, atMs: number, immediate = false): DetectorFinding | null {
    const { adminRoutePrefixes, adminRouteExemptPrefixes } = this.config;
    if (isAdminSuccess(line, adminRoutePrefixes, adminRouteExemptPrefixes)) {
      setBounded(this.lastSuccess, line.remoteAddr, atMs, MAX_TRACKED_SOURCES);
      return null;
    }
    const finding = detectUnexpectedAdminAccess(line, this.config);
    if (!finding || line.status !== 401 || immediate || isTrickyPath(line.path)) return finding;

    const entry = this.countRejection(line.remoteAddr, atMs);
    if (entry.times.length < REJECTION_THRESHOLD) return null;
    const success = this.lastSuccess.get(line.remoteAddr);
    if (success !== undefined && atMs - success < SUCCESS_MEMORY_MS) return null;
    if (entry.reportedAtMs !== null && atMs - entry.reportedAtMs < REJECTION_WINDOW_MS) return null;
    entry.reportedAtMs = atMs;
    return {
      ...finding,
      summary: `${REJECTION_THRESHOLD} unauthorized admin-route requests within 5 minutes, latest "${line.method} ${storedPath(line.path)}" -> 401`,
    };
  }

  private countRejection(source: string, atMs: number): Rejections {
    const previous = this.rejections.get(source);
    const times = (previous?.times ?? []).filter((t) => atMs - t < REJECTION_WINDOW_MS);
    times.push(atMs);
    const entry: Rejections = {
      times: times.slice(-REJECTION_THRESHOLD),
      reportedAtMs: previous?.reportedAtMs ?? null,
    };
    setBounded(this.rejections, source, entry, MAX_TRACKED_SOURCES);
    return entry;
  }
}
