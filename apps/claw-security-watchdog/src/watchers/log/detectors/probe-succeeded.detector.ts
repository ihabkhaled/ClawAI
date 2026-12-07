import { pathnameOf } from '../../request-path';
import type { DetectorFinding, ParsedNginxAccessLine } from '../types';

const SERVED_STATUSES: ReadonlySet<number> = new Set([200, 206]);
const READING_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST']);

const ENV_FILE = /^\.env(?:rc)?(?:$|[._~-])/;
const SECRET_DIRECTORIES: ReadonlySet<string> = new Set(['.git', '.aws', '.ssh']);
const SECRET_FILES: ReadonlySet<string> = new Set([
  'id_rsa',
  'id_ed25519',
  'wp-config.php',
  'phpinfo.php',
]);
const DUMP_FILE = /\.(?:sql|bak)(?:\.(?:gz|zip|bz2|xz))?$/;

/** The path as a server would read it: no query, decoded once, single slashes, lower case. */
function readablePath(rawPath: string): string {
  const pathname = pathnameOf(rawPath);
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Not valid encoding: read it as written.
  }
  return decoded.toLowerCase().replace(/\/{2,}/g, '/');
}

/**
 * True for a path no part of this product serves. `/api/v1/` is left out: those are application routes
 * whose last segment may be a user's own file name.
 */
export function isSecretPath(rawPath: string): boolean {
  const path = readablePath(rawPath);
  if (path.startsWith('/api/v1/')) return false;
  const segments = path.split('/').filter((segment) => segment !== '');
  const last = segments.at(-1) ?? '';
  if (segments.some((segment) => ENV_FILE.test(segment))) return true;
  if (segments.slice(0, -1).some((segment) => SECRET_DIRECTORIES.has(segment))) return true;
  if (SECRET_FILES.has(last)) return true;
  return DUMP_FILE.test(last) && !path.startsWith('/_next/') && !path.startsWith('/api/');
}

/** A probe for a secret file that the edge ANSWERED with content: assume it leaked. */
export function detectProbeSucceeded(line: ParsedNginxAccessLine): DetectorFinding | null {
  if (!SERVED_STATUSES.has(line.status) || !READING_METHODS.has(line.method)) return null;
  if (!isSecretPath(line.path)) return null;
  const path = pathnameOf(line.path);
  return {
    severity: 'confirmed-threat',
    kind: 'probe-succeeded',
    source: line.remoteAddr,
    summary: `A request for a secret or dangerous path was served: "${line.method} ${path}" -> ${line.status}`,
    evidence: {
      method: line.method,
      path,
      status: line.status,
      bytesSent: line.bytesSent,
      userAgent: line.userAgent,
    },
  };
}
