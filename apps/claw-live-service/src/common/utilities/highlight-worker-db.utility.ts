import { hkdfSync } from 'node:crypto';

import {
  HIGHLIGHT_WORKER_DB_DERIVATION_INFO,
  HIGHLIGHT_WORKER_DB_ROLE,
} from '../constants/highlight-worker-access.constants';

/**
 * The restricted role's password: derived from the worker token with HKDF, so one secret serves both and
 * no second value can drift. Both containers that hold the token compute the same one. The token is 256
 * random bits, so this is key derivation, not the hashing of a password somebody chose.
 */
export function deriveHighlightWorkerDbPassword(workerToken: string): string {
  const key = hkdfSync('sha256', workerToken, '', HIGHLIGHT_WORKER_DB_DERIVATION_INFO, 32);
  return Buffer.from(key).toString('hex');
}

/**
 * Why a database URL may not be the worker's, or null. It must name the restricted role and carry no
 * password: a URL with one is somebody else's credential (the owner of `claw_live` can run programs
 * on the database host). Never echoes the URL.
 */
export function highlightWorkerDatabaseUrlProblem(databaseUrl: string): string | null {
  if (!URL.canParse(databaseUrl)) return 'LIVE_DATABASE_URL is not a URL';
  const url = new URL(databaseUrl);
  if (url.username !== HIGHLIGHT_WORKER_DB_ROLE) {
    return `LIVE_DATABASE_URL must name the role ${HIGHLIGHT_WORKER_DB_ROLE} for the highlight worker`;
  }
  if (url.password !== '' || url.searchParams.has('password') || url.searchParams.has('user')) {
    return 'LIVE_DATABASE_URL must carry no password or user parameter for the highlight worker';
  }
  return null;
}

/** The URL the worker's database client connects with: the checked URL plus the derived password. */
export function highlightWorkerDatabaseUrl(databaseUrl: string, workerToken: string): string {
  const url = new URL(databaseUrl);
  url.password = deriveHighlightWorkerDbPassword(workerToken);
  return url.toString();
}
