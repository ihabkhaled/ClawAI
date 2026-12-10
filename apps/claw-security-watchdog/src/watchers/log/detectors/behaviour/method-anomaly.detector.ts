import { storedRequestText, toHttpEvidence } from '../../../../outcome/http-evidence';
import { setBounded } from '../../../bounded-map';
import type { DetectorFinding, ParsedNginxAccessLine } from '../../types';
import {
  MAX_TRACKED_SOURCES,
  METHOD_ANOMALY_REPEAT_MS,
  ORDINARY_METHODS,
  REJECTED_REQUEST_THRESHOLD,
} from './behaviour.constants';

const METHOD_SHAPE = /^[A-Z-]{1,20}$/;
const PROTOCOL_SHAPE = /^HTTP\/\d(?:\.\d)?$/;

/** nginx writes `"-"` when it has no request line to log. */
function hasNoRequestLine(line: Pick<ParsedNginxAccessLine, 'method' | 'path'>): boolean {
  return (line.method === '' || line.method === '-') && line.path === '';
}

/** What is wrong with the request line, or null. A missing one says nothing by itself (see below). */
export function describeRequestLineAnomaly(
  line: Pick<ParsedNginxAccessLine, 'method' | 'path' | 'protocol'>,
): 'unusual-method' | 'malformed-request-line' | null {
  const { method, path, protocol } = line;
  if (hasNoRequestLine(line)) return null;
  if (!METHOD_SHAPE.test(method) || path === '' || !PROTOCOL_SHAPE.test(protocol)) {
    return 'malformed-request-line';
  }
  return ORDINARY_METHODS.has(method) ? null : 'unusual-method';
}

/**
 * TRACE, PROPFIND, CONNECT and request lines that are not HTTP. One event per address per 10 minutes.
 *
 * Over HTTP/2 nginx rejects some requests (a path that climbs above the root) and logs `"-" 400`, so
 * what was asked is lost. One such line is ordinary; several from one address are reported. A 408, or a
 * 400 that sent no bytes, is an idle or closed connection and is not counted.
 */
export class MethodAnomalyDetector {
  private readonly reported = new Map<string, number>();
  private readonly rejected = new Map<string, number[]>();

  get trackedSources(): number {
    return Math.max(this.reported.size, this.rejected.size);
  }

  observe(line: ParsedNginxAccessLine, atMs: number): DetectorFinding | null {
    const rejected = this.countRejected(line, atMs);
    const anomaly =
      rejected >= REJECTED_REQUEST_THRESHOLD
        ? 'rejected-request'
        : describeRequestLineAnomaly(line);
    if (!anomaly) return null;
    const evidence = toHttpEvidence(line);
    // A different answer is reported at once: a served one must not hide behind a refused one.
    const key = `${line.remoteAddr} ${evidence.outcome}`;
    const last = this.reported.get(key);
    if (last !== undefined && atMs - last < METHOD_ANOMALY_REPEAT_MS) return null;
    setBounded(this.reported, key, atMs, MAX_TRACKED_SOURCES);
    const what =
      anomaly === 'unusual-method'
        ? `Unusual request method "${storedRequestText(line.method, 20)}"`
        : 'Malformed request line';
    return {
      severity: 'suspicious',
      kind: 'method-anomaly',
      outcome: evidence.outcome,
      source: line.remoteAddr,
      summary:
        anomaly === 'rejected-request'
          ? `${rejected} requests from "${line.remoteAddr}" rejected by the web server (400). What was asked is not in the log.`
          : `${what} from "${line.remoteAddr}" -> ${evidence.status ?? 'status unreadable'}`,
      evidence: { ...evidence, anomaly, ...(anomaly === 'rejected-request' ? { rejected } : {}) },
    };
  }

  /** How many rejected, unlogged requests this address sent within the window, this one included. */
  private countRejected(line: ParsedNginxAccessLine, atMs: number): number {
    if (!hasNoRequestLine(line) || line.status !== 400 || line.bytesSent === 0) return 0;
    const times = [
      ...(this.rejected.get(line.remoteAddr) ?? []).filter(
        (time) => atMs - time < METHOD_ANOMALY_REPEAT_MS,
      ),
      atMs,
    ].slice(-REJECTED_REQUEST_THRESHOLD);
    setBounded(this.rejected, line.remoteAddr, times, MAX_TRACKED_SOURCES);
    return times.length;
  }
}
