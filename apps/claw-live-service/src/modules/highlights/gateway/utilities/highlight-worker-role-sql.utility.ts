import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

import { HIGHLIGHT_WORKER_DB_ROLE } from '../../../../common/constants/highlight-worker-access.constants';
import {
  HIGHLIGHT_SCRAM_ITERATIONS,
  HIGHLIGHT_SCRAM_KEY_BYTES,
  HIGHLIGHT_SCRAM_SALT_BYTES,
  HIGHLIGHT_SCRAM_VERIFIER_PATTERN,
  HIGHLIGHT_WORKER_CLIP_EDIT_COLUMNS,
  HIGHLIGHT_WORKER_GUARD_STATEMENTS,
  HIGHLIGHT_WORKER_JOB_COLUMNS,
  HIGHLIGHT_WORKER_ROLE_CONNECTION_LIMIT,
  HIGHLIGHT_WORKER_TABLE_GRANTS,
  HIGHLIGHT_WORKER_TOMBSTONE_COLUMNS,
  HIGHLIGHT_WORKER_UPLOAD_COLUMNS,
} from '../constants/highlight-worker-grants.constants';

/**
 * Postgres's own password verifier (RFC 5802). The database stores exactly this, so the password
 * itself is never in a statement a database log could keep.
 */
export function highlightScramVerifier(
  password: string,
  salt: Buffer = randomBytes(HIGHLIGHT_SCRAM_SALT_BYTES),
): string {
  const salted = pbkdf2Sync(
    password,
    salt,
    HIGHLIGHT_SCRAM_ITERATIONS,
    HIGHLIGHT_SCRAM_KEY_BYTES,
    'sha256',
  );
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest('base64');
  const serverKey = createHmac('sha256', salted).update('Server Key').digest('base64');
  return `SCRAM-SHA-256$${String(HIGHLIGHT_SCRAM_ITERATIONS)}:${salt.toString('base64')}$${storedKey}:${serverKey}`;
}

/**
 * The statements that make the role what ADR-237 says, from any earlier state: create it if missing,
 * set its password and attributes, take every privilege away, grant the list, install the guards.
 * Throws on a verifier that is not one, so nothing else can reach the quoted literal.
 */
export function highlightWorkerRoleStatements(verifier: string): string[] {
  if (!HIGHLIGHT_SCRAM_VERIFIER_PATTERN.test(verifier)) {
    throw new RangeError('not a SCRAM verifier');
  }
  const role = HIGHLIGHT_WORKER_DB_ROLE;
  return [
    `DO $create$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role}; END IF;
END $create$`,
    `ALTER ROLE ${role} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT ${String(HIGHLIGHT_WORKER_ROLE_CONNECTION_LIMIT)} PASSWORD '${verifier}'`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${role}`,
    `GRANT USAGE ON SCHEMA public TO ${role}`,
    ...HIGHLIGHT_WORKER_TABLE_GRANTS.map(
      ([table, privileges]) => `GRANT ${privileges} ON TABLE ${table} TO ${role}`,
    ),
    `GRANT UPDATE (${HIGHLIGHT_WORKER_JOB_COLUMNS.join(', ')}) ON TABLE highlight_jobs TO ${role}`,
    `GRANT UPDATE (${HIGHLIGHT_WORKER_TOMBSTONE_COLUMNS.join(', ')}) ON TABLE highlight_tombstones TO ${role}`,
    `GRANT UPDATE (${HIGHLIGHT_WORKER_UPLOAD_COLUMNS.join(', ')}) ON TABLE highlight_uploads TO ${role}`,
    `GRANT UPDATE (${HIGHLIGHT_WORKER_CLIP_EDIT_COLUMNS.join(', ')}) ON TABLE highlight_clip_edits TO ${role}`,
    ...HIGHLIGHT_WORKER_GUARD_STATEMENTS,
  ];
}
