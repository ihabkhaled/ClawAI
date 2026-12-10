import { randomBytes } from 'node:crypto';
import type { ParsedNginxAccessLine } from '../watchers/log/types';

/** New on every start and never configured, so nobody outside this process can know it in advance. */
const MARKER = randomBytes(16).toString('hex');

/**
 * A dot path: the edge's scanner rules refuse it with their own 404, nothing is behind it, and no
 * fail2ban filter counts it.
 */
export const SELF_PROBE_PATH = `/.claw-self-test/${MARKER}`;
export const SELF_PROBE_USER_AGENT = 'claw-watchdog-self-test';

/**
 * True only for the watchdog's own test request. Every part the sender controls must be exactly what we
 * send: an added query, header payload or path suffix makes it an ordinary request again.
 */
export function isSelfProbeRequest(line: ParsedNginxAccessLine): boolean {
  return (
    line.method === 'GET' &&
    line.path === SELF_PROBE_PATH &&
    line.userAgent === SELF_PROBE_USER_AGENT &&
    line.referer === '-'
  );
}
