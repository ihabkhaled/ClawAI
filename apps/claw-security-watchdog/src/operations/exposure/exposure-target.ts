import { loadCertVulnWatcherConfig } from '../../watchers/cert-vuln/config';

/** A DNS name with at least one dot and an alphabetic top level: no scheme, port, path or IP address. */
// eslint-disable-next-line security/detect-unsafe-regex -- every repetition is bounded and the length is capped at 253.
const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,10}[a-z]{2,63}$/;

/**
 * The one host this service may look at from outside: the first entry of `WATCHDOG_MONITORED_DOMAINS`,
 * which the operator sets in the server's configuration. There is no other way to name a target. null
 * (nothing configured, or not a plain host name) turns the check off.
 */
export function loadExposureTarget(
  domains: readonly string[] = loadCertVulnWatcherConfig().monitoredDomains,
): string | null {
  const first = domains[0]?.trim().toLowerCase() ?? '';
  return HOSTNAME.test(first) ? first : null;
}
