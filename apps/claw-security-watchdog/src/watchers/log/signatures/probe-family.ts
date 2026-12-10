import { KNOWN_CVE_PATHS } from './known-cve-paths.constants';
import { normaliseRequestText } from './normalise';
import type { ProbeFamily, ProbeFamilyRule } from './signature.types';

/**
 * Known probe sets, most specific first: the first rule that matches names the request.
 * To add one, add an entry here (or in the known-CVE file) and a line to the spec's table.
 */
export const PROBE_FAMILY_RULES: readonly ProbeFamilyRule[] = [
  ...KNOWN_CVE_PATHS,
  {
    id: 'vite-fs-read',
    name: 'Vite dev-server file read',
    cves: ['CVE-2025-30208', 'CVE-2025-31125', 'CVE-2025-31486'],
    pattern: /^[^?]*\/@fs\//,
  },
  {
    id: 'env-file-hunt',
    name: '.env file hunt',
    cves: [],
    pattern: /^[^?]*\/\.env(?:[./_~-]|\?|$)/,
  },
  {
    id: 'wordpress',
    name: 'WordPress probe',
    cves: [],
    pattern: /^[^?]*\/(?:wp-admin|wp-login\.php|wp-content|wp-includes|wp-json|xmlrpc\.php)/,
  },
  {
    id: 'spring-actuator',
    name: 'Spring Boot Actuator probe',
    cves: [],
    pattern: /^[^?]*\/actuator(?:\/|\?|$)/,
  },
  {
    id: 'generic-lfi',
    name: 'Local file inclusion probe',
    cves: [],
    pattern: /(?:\.\.\/){2}|\betc\/(?:passwd|shadow)\b|\bproc\/self\/environ\b|\bwin\.ini\b/,
  },
];

/** The probe set a request target (path and query, as logged) belongs to, or null. */
export function probeFamilyOf(requestTarget: string): ProbeFamily | null {
  const target = normaliseRequestText(requestTarget);
  const rule = PROBE_FAMILY_RULES.find((candidate) => candidate.pattern.test(target));
  return rule === undefined ? null : { id: rule.id, name: rule.name, cves: [...rule.cves] };
}
