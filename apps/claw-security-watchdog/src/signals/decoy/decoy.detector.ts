import { toHttpEvidence } from '../../outcome/http-evidence';
import { setBounded } from '../../watchers/bounded-map';
import type { DetectorFinding, ParsedNginxAccessLine } from '../../watchers/log/types';
import { SIGNAL_KINDS } from '../signals.constants';
import { DECOY_FILE_PATHS, DECOY_LOGIN_PATHS } from './decoy-paths.constants';

/** One event per address and decoy in this long. */
const REPEAT_MS = 60 * 60_000;
const MAX_TRACKED = 5_000;

function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The path as nginx matches a location: no query, decoded, single slashes, lower case. */
function locationPath(target: string): string {
  const path = decoded(target.split('?')[0] ?? '')
    .toLowerCase()
    .replaceAll(/\/{2,}/g, '/');
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

export function decoyTypeOf(target: string): 'login' | 'file' | null {
  const path = locationPath(target);
  if (DECOY_LOGIN_PATHS.includes(path)) return 'login';
  return DECOY_FILE_PATHS.includes(path) ? 'file' : null;
}

export class DecoyDetector {
  private readonly reported = new Map<string, number>();

  observe(line: ParsedNginxAccessLine, atMs: number): DetectorFinding | null {
    const decoy = decoyTypeOf(line.path);
    if (decoy === null) return null;
    const key = `${line.remoteAddr}|${locationPath(line.path)}`;
    const last = this.reported.get(key);
    if (last !== undefined && atMs - last < REPEAT_MS) return null;
    setBounded(this.reported, key, atMs, MAX_TRACKED);
    const evidence = toHttpEvidence(line);
    return {
      // A verified search crawler only follows links: someone else published the address.
      severity: line.crawlerVerdict === 'verified' ? 'suspicious' : 'confirmed-threat',
      kind: SIGNAL_KINDS.DECOY_HIT,
      source: line.remoteAddr,
      outcome: evidence.outcome,
      summary: `A decoy address was requested: "${evidence.method} ${evidence.path}"`,
      evidence: { ...evidence, decoy },
    };
  }
}
