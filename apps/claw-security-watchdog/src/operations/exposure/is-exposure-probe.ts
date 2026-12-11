import { randomBytes } from 'node:crypto';
import type { ParsedNginxAccessLine } from '../../watchers/log/types';
import { EXPOSURE_FILES } from './exposure.constants';

/** New on every start and never configured, so nobody outside this process can know it in advance. */
export const EXPOSURE_USER_AGENT = `claw-watchdog-exposure ${randomBytes(16).toString('hex')}`;

const OWN_PATHS: ReadonlySet<string> = new Set(['/', ...EXPOSURE_FILES.map((file) => file.path)]);

/**
 * True only for the watchdog's own outside-in requests, which ask for files an attacker also asks
 * for. Every part must be exactly what is sent: another path, a query or a referer makes it an
 * ordinary request again.
 */
export function isExposureProbeRequest(line: ParsedNginxAccessLine): boolean {
  return (
    line.method === 'GET' &&
    line.userAgent === EXPOSURE_USER_AGENT &&
    line.referer === '-' &&
    OWN_PATHS.has(line.path)
  );
}
