import { classifyHttpOutcome } from '../../outcome/classify-outcome';
import type { NginxFinding, ParsedNginxAccessLine } from './types';

export interface InternalPathLeakConfig {
  /** Path prefixes that must never be reachable from the edge (always 404, see `locations.conf`). */
  internalOnlyPathPrefixes: string[];
}

/**
 * Flags a request to a route that is documented to always answer 404 at the edge — e.g.
 * `/api/v1/internal/` and `/api/v1/llamacpp/internal/`, which `infra/nginx/locations.conf`
 * closes explicitly so service-to-service-only surfaces never leave the stack (rule 73). A
 * request to one of these prefixes that got anything OTHER than 404 means that 404 block is
 * missing, mis-ordered, or shadowed by a broader `location` — i.e. the control it exists to
 * enforce has already failed, so this is 'confirmed-threat' on the first occurrence, not a
 * single-signal 'suspicious' maybe.
 */
export function detectInternalPathLeak(
  line: ParsedNginxAccessLine,
  config: InternalPathLeakConfig,
): NginxFinding | null {
  const matchedPrefix = config.internalOnlyPathPrefixes.find((prefix) =>
    line.path.startsWith(prefix),
  );
  if (matchedPrefix === undefined) return null;
  if (line.status === 404) return null;

  return {
    severity: 'confirmed-threat',
    kind: 'internal-path-leak',
    outcome: classifyHttpOutcome({ status: line.status, path: line.path, crawlerVerdict: 'none' }),
    source: line.remoteAddr,
    summary: `Internal-only route "${matchedPrefix}" answered ${line.status} instead of 404: "${line.method} ${line.path}" reached the edge`,
    evidence: {
      matchedPrefix,
      method: line.method,
      path: line.path,
      status: line.status,
      userAgent: line.userAgent,
    },
  };
}
