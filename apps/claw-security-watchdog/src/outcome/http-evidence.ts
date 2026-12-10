import { redactText } from '../explorer/export-redact';
import type { ParsedNginxAccessLine } from '../watchers/log/types';
import type { AttackOutcome } from './attack-outcome.constants';
import { classifyHttpOutcome } from './classify-outcome';

const MAX_ID = 64;
const MAX_PATH = 600;
const MAX_HEADER = 300;
const MAX_LINE = 1_600;

/** Request text is typed by whoever sent it: secrets are removed and the length is capped before storing. */
export function storedRequestText(text: string, max: number): string {
  const redacted = redactText(text);
  return redacted.length > max ? `${redacted.slice(0, max)}…` : redacted;
}

export const storedPath = (path: string): string => storedRequestText(path, MAX_PATH);

export interface HttpEvidence {
  method: string;
  path: string;
  /** null when the log line carried no readable status. */
  status: number | null;
  bytesSent: number | null;
  outcome: AttackOutcome;
  referer: string;
  userAgent: string;
  line: string;
  /** The next four come from access log v2 and are absent when the line did not carry them. */
  requestId?: string;
  /** Address of the service that answered. */
  upstream?: string;
  host?: string;
  /** Seconds. */
  requestTime?: number;
}

function edgeEvidence(
  edge: ParsedNginxAccessLine['edge'],
): Pick<HttpEvidence, 'requestId' | 'upstream' | 'host' | 'requestTime'> {
  if (!edge) return {};
  return {
    ...(edge.requestId ? { requestId: storedRequestText(edge.requestId, MAX_ID) } : {}),
    ...(edge.upstreamAddr ? { upstream: storedRequestText(edge.upstreamAddr, MAX_HEADER) } : {}),
    ...(edge.host ? { host: storedRequestText(edge.host, MAX_HEADER) } : {}),
    ...(edge.requestTime === null ? {} : { requestTime: edge.requestTime }),
  };
}

/** The facts of one access-log line that every HTTP finding keeps. */
export function toHttpEvidence(line: ParsedNginxAccessLine): HttpEvidence {
  const outcome = classifyHttpOutcome(line);
  return {
    method: storedRequestText(line.method, MAX_HEADER),
    path: storedPath(line.path),
    status: outcome === 'unknown' && line.status === 0 ? null : line.status,
    bytesSent: Number.isInteger(line.bytesSent) && line.bytesSent >= 0 ? line.bytesSent : null,
    outcome,
    referer: storedRequestText(line.referer, MAX_HEADER),
    userAgent: storedRequestText(line.userAgent, MAX_HEADER),
    line: storedRequestText(line.raw, MAX_LINE),
    ...edgeEvidence(line.edge),
  };
}
