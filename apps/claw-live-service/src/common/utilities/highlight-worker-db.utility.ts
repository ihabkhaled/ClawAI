import { createHmac } from 'node:crypto';

import {
  HIGHLIGHT_WORKER_DB_PASSWORD_LABEL,
  HIGHLIGHT_WORKER_DB_ROLE,
} from '../constants/highlight-worker-access.constants';

/**
 * The restricted role's password: an HMAC of the worker token, so one secret serves both and no
 * second value can drift. Both containers that hold the token compute the same one.
 */
export function deriveHighlightWorkerDbPassword(workerToken: string): string {
  return createHmac('sha256', workerToken).update(HIGHLIGHT_WORKER_DB_PASSWORD_LABEL).digest('hex');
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
