import { setBounded } from '../../bounded-map';
import { pathnameOf } from '../../request-path';
import type { DetectorFinding, ParsedNginxAccessLine } from '../types';

/** `POST /api/v1/auth/login` (auth.controller.ts, `location = /api/v1/auth/login` in nginx). */
const LOGIN_PATH = '/api/v1/auth/login';
const FAILURE_THRESHOLD = 5;
const MEMORY_MS = 15 * 60_000;
const MAX_TRACKED_SOURCES = 5_000;

interface SourceHistory {
  failures: number[];
  signatureAtMs: number | null;
  reportedAtMs: number | null;
}

/** The router ignores case, a trailing slash and encoding, so those variants count too. */
function isLoginRequest(line: ParsedNginxAccessLine): boolean {
  if (line.method !== 'POST') return false;
  const pathname = pathnameOf(line.path);
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Not valid encoding: compare it as written.
  }
  return (
    decoded
      .toLowerCase()
      .replace(/\/{2,}/g, '/')
      .replace(/\/$/, '') === LOGIN_PATH
  );
}

/**
 * A source that failed to sign in 5 times, or sent an attack signature, and THEN signs in. A success
 * does not reset the count (an attacker could sign in to their own account between guesses); only a
 * report does.
 */
export class CredentialAttackDetector {
  private readonly bySource = new Map<string, SourceHistory>();

  observe(
    line: ParsedNginxAccessLine,
    atMs: number,
    hasAttackSignature: boolean,
  ): DetectorFinding | null {
    const login = isLoginRequest(line);
    const failed = login && line.status === 401;
    const succeeded = login && line.status >= 200 && line.status <= 299;
    const known = this.bySource.get(line.remoteAddr);
    if (!failed && !hasAttackSignature && !(succeeded && known)) return null;

    const history: SourceHistory = {
      failures: (known?.failures ?? []).filter((t) => atMs - t < MEMORY_MS),
      signatureAtMs: hasAttackSignature ? atMs : (known?.signatureAtMs ?? null),
      reportedAtMs: known?.reportedAtMs ?? null,
    };
    if (failed) history.failures = [...history.failures, atMs].slice(-FAILURE_THRESHOLD);
    setBounded(this.bySource, line.remoteAddr, history, MAX_TRACKED_SOURCES);
    return succeeded ? this.judgeSuccess(line, history, atMs) : null;
  }

  private judgeSuccess(
    line: ParsedNginxAccessLine,
    history: SourceHistory,
    atMs: number,
  ): DetectorFinding | null {
    const failedLogins = history.failures.length;
    const afterFailures = failedLogins >= FAILURE_THRESHOLD;
    const afterSignature =
      history.signatureAtMs !== null && atMs - history.signatureAtMs < MEMORY_MS;
    if (!afterFailures && !afterSignature) return null;
    if (history.reportedAtMs !== null && atMs - history.reportedAtMs < MEMORY_MS) return null;
    history.reportedAtMs = atMs;
    history.failures = [];
    history.signatureAtMs = null;
    return {
      severity: 'confirmed-threat',
      kind: 'credential-attack-succeeded',
      source: line.remoteAddr,
      summary: `Sign-in succeeded from "${line.remoteAddr}" right after ${
        afterFailures ? 'repeated failed sign-ins' : 'an attack-signature request'
      }`,
      evidence: {
        status: line.status,
        failedLogins,
        attackSignatureSeen: afterSignature,
        windowMs: MEMORY_MS,
        userAgent: line.userAgent,
      },
    };
  }
}
