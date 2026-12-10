import type { EdgeLogFields } from '../watchers/log/types';
import type { AttackOutcome } from './attack-outcome.constants';
import { SCANNER_PROBE_MAX_LENGTH, SCANNER_PROBE_PATTERNS } from './scanner-probe.constants';

/**
 * A pattern that starts at "any `?`" is anchored to the first one: it matches the same targets, and a
 * run of question marks cannot make it quadratic.
 */
const anchored = (pattern: string): string =>
  pattern.startsWith(String.raw`\?`) ? `^[^?]*${pattern}` : pattern;

const SCANNER_PROBES: readonly RegExp[] = SCANNER_PROBE_PATTERNS.map(
  // eslint-disable-next-line security/detect-non-literal-regexp -- built from constants only.
  (pattern) => new RegExp(anchored(pattern), 'i'),
);

/** True when nginx's own scanner rules match the request target (path and query, as logged). */
export function isScannerProbe(requestTarget: string): boolean {
  const target = requestTarget.slice(0, SCANNER_PROBE_MAX_LENGTH);
  return SCANNER_PROBES.some((probe) => probe.test(target));
}

export interface AnsweredRequest {
  status: number;
  path: string;
  crawlerVerdict: string;
  /** What nginx logged about who answered; absent on old-format lines, where it is inferred. */
  edge?: Pick<EdgeLogFields, 'upstreamStatus' | 'upstreamAddr' | 'scannerProbe'>;
}

/** A 4xx other than 429/444: did nginx say no by itself, or did a service? */
function classifyClientError(request: AnsweredRequest): AttackOutcome {
  const { status, edge } = request;
  const notFound = status === 404 ? 'not-found' : 'refused';
  if (status === 403 && request.crawlerVerdict === 'fake') return 'refused-at-edge';
  if (!edge) {
    return status === 404 && isScannerProbe(request.path) ? 'refused-at-edge' : notFound;
  }
  // nginx answers a matched probe with its own 404 before choosing an upstream.
  if (status === 404 && edge.scannerProbe === true) return 'refused-at-edge';
  // An address without a status is a client that gave up while a service was working.
  return edge.upstreamStatus === '' && edge.upstreamAddr === '' ? 'refused-at-edge' : notFound;
}

/** What the server answered. Anything that cannot be read is `unknown`, never a refusal. */
export function classifyHttpOutcome(request: AnsweredRequest): AttackOutcome {
  const { status } = request;
  if (!Number.isInteger(status) || status < 200 || status > 599) return 'unknown';
  if (status <= 299) return 'served';
  if (status <= 399) return 'redirected';
  if (status >= 500) return 'server-error';
  if (status === 429) return 'rate-limited';
  if (status === 444) return 'refused-at-edge';
  // 499: the client hung up. Unless the line proves no service was asked, it may have acted.
  const { edge } = request;
  const neverForwarded = edge?.upstreamStatus === '' && edge.upstreamAddr === '';
  if (status === 499 && !neverForwarded) return 'unknown';
  return classifyClientError(request);
}
