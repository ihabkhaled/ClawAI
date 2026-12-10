import { storedPath, toHttpEvidence } from '../../../outcome/http-evidence';
import { pathnameOf } from '../../request-path';
import { readablePath } from '../readable-path';
import type { DetectorFinding, ParsedNginxAccessLine } from '../types';

const SERVED_STATUSES: ReadonlySet<number> = new Set([200, 206]);
const READING_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST']);

// `;` and a space are how `/.env;.js` and `/.env%20` slip past a rule that wants the exact name.
const ENV_FILE = /^\.env(?:rc)?(?:$|[._~;\s-])/;
const SECRET_DIRECTORIES: ReadonlySet<string> = new Set([
  '.git',
  '.aws',
  '.ssh',
  '.docker',
  '.kube',
  '.svn',
]);
const SECRET_FILES: ReadonlySet<string> = new Set([
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'wp-config.php',
  'phpinfo.php',
  '.htpasswd',
  '.htaccess',
  '.npmrc',
  '.netrc',
  '.pgpass',
  '.git-credentials',
  '.bash_history',
  '.zsh_history',
  '.ds_store',
  'credentials.json',
  'secrets.json',
  'secret.json',
  'config.json',
  'package.json',
  'package-lock.json',
  'composer.json',
  'composer.lock',
  'yarn.lock',
  'pnpm-lock.yaml',
  'web.config',
  'server-status',
  'server-info',
]);
const COMPOSE_FILE = /^docker-compose[^/]{0,60}\.ya?ml$/;
const DUMP_FILE = /\.(?:sql|bak)(?:\.(?:gz|zip|bz2|xz))?$/;
/**
 * Backups, databases, keys and config files: the extensions nginx's scanner map refuses. The website
 * serves none of them (its sitemaps and feeds are `.xml`, its text files `.txt`).
 */
const SECRET_EXTENSION =
  /\.(?:sqlite3?|db|rdb|backup|old|orig|swp|save|log|ini|conf|cfg|toml|ya?ml|pem|key|p12|pfx|tar|tgz|zip|rar|7z|tar\.gz)$/;
/** Spring Boot actuator pages that hand out settings or memory. */
const ACTUATOR = /\/actuator\/(?:env|heapdump|configprops|threaddump|mappings|logfile|beans)\b/;

/**
 * True for a path no part of this product serves. Under `/api/v1/` the last segment may be a user's own
 * file name, so there only a secret at the very root of the API counts.
 */
export function isSecretPath(rawPath: string): boolean {
  const path = readablePath(rawPath);
  const segments = path
    .split('/')
    .map((segment) => segment.trimEnd())
    .filter((segment) => segment !== '');
  if (path.startsWith('/api/v1/')) {
    const root = segments[2] ?? '';
    return ENV_FILE.test(root) || SECRET_DIRECTORIES.has(root);
  }
  const last = segments.at(-1) ?? '';
  if (segments.some((segment) => ENV_FILE.test(segment) || SECRET_DIRECTORIES.has(segment))) {
    return true;
  }
  if (path.startsWith('/_next/')) return false;
  if (SECRET_FILES.has(last) || COMPOSE_FILE.test(last) || ACTUATOR.test(path)) return true;
  if (path.startsWith('/api/')) return false;
  return DUMP_FILE.test(last) || SECRET_EXTENSION.test(last);
}

/** A probe for a secret file that the edge ANSWERED with content: assume it leaked. */
export function detectProbeSucceeded(line: ParsedNginxAccessLine): DetectorFinding | null {
  if (!SERVED_STATUSES.has(line.status) || !READING_METHODS.has(line.method)) return null;
  if (!isSecretPath(line.path)) return null;
  const path = storedPath(pathnameOf(line.path));
  return {
    severity: 'confirmed-threat',
    kind: 'probe-succeeded',
    outcome: 'served',
    source: line.remoteAddr,
    summary: `A request for a secret or dangerous path was served: "${line.method} ${path}" -> ${line.status}`,
    // The path without its query: a query may carry the scanner's own token.
    evidence: { ...toHttpEvidence({ ...line, path, raw: '' }), outcome: 'served' },
  };
}
